import { useSyncExternalStore } from 'react'
import { getData, saveData } from '@/plugins/storage'
import {
  downloadFile,
  stopDownload,
  mkdir,
  unlink,
  writeFile,
  moveFile,
  existsFile,
  privateStorageDirectoryPath,
} from '@/utils/fs'
import { getMusicUrl } from '@/core/music'
import { toast } from '@/utils/tools'
import { filterFileName, sizeFormate } from '@/utils'
import settingState from '@/store/setting/state'
import { qualityFileExt, qualityLabelKey, normalizeQuality, parseSizeText, resolveRequestQuality } from '@/core/music/quality'
import { startLocalSession } from '@/core/localMusic/playbackSession'
import { embedDownloadMetadata, emptyMetadataStatus, type MetadataStatus } from './metadata'

/** 独立前缀，不参与原版备份 / 同步，方便后续同步上游 */
export const DOWNLOAD_TASKS_KEY = '@lxm_download_tasks_v1'
/** 下载目录也是独立键，同样不写进设置，避免污染原版备份 / 同步数据 */
export const DOWNLOAD_DIR_KEY = '@lxm_download_dir_v1'
/** 用 App 私有文档目录作为默认值：各 Android 版本都无需申请存储权限 */
export const DOWNLOAD_DIR = `${privateStorageDirectoryPath}/music`

export type DownloadStatus = 'waiting' | 'downloading' | 'paused' | 'error' | 'completed'

export interface DownloadTask {
  id: string
  musicInfo: LX.Music.MusicInfoOnline
  /** 用户选择的音质；若音源实际降级，下载完成后会校正为实际音质 */
  quality: LX.Quality
  /** 请求音源 URL 时真正使用的 key（部分新音质在当前 SDK 里是别名） */
  requestQuality?: LX.Quality
  /** 弹窗里该档位显示的真实大小（字节），用于下载后判断是否被降级 */
  expectedSize?: number | null
  /** 实际下载到的音质与所选不一致时标记，界面会给出提示 */
  downgraded?: boolean
  /** 标签 / 封面 / 歌词的写入状态 */
  metadataStatus?: MetadataStatus
  fileName: string
  filePath: string
  status: DownloadStatus
  downloaded: number
  total: number
  speed: string
  error: string
  createdAt: number
}

let tasks: DownloadTask[] = []
let initialized = false
let busy = false
let activeJobId: number | null = null
let activeTaskId: string | null = null
/** 当前正在进行的 RNFS 下载 promise，移除任务时要等它结束再删文件 */
let activeJobPromise: Promise<any> | null = null
/** 已标记移除的任务：即使底层下载刚完成，也不能再写回「已完成」 */
const cancelledIds = new Set<string>()
let persistTimer: ReturnType<typeof setTimeout> | null = null

const listeners = new Set<() => void>()
const emit = () => { for (const listener of listeners) listener() }
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const snapshot = () => tasks

/** 下载管理页订阅任务列表 */
export const useDownloadTasks = (): DownloadTask[] => useSyncExternalStore(subscribe, snapshot, snapshot)
export const getDownloadTasks = () => tasks

/* ------------------------------------------------------------------ *
 * 下载位置
 * ------------------------------------------------------------------ */

let downloadDir = DOWNLOAD_DIR

export const getDownloadDir = () => downloadDir
/** 下载页订阅当前目录（目录变化会触发重渲染） */
export const useDownloadDir = (): string => useSyncExternalStore(subscribe, getDownloadDir, getDownloadDir)

export const setDownloadDir = (dir: string) => {
  downloadDir = dir
  emit()
  void saveData(DOWNLOAD_DIR_KEY, dir)
}

/** 实测目录是否可写：创建目录 → 写测试文件 → 删除测试文件 */
export const validateDownloadDir = async(dir: string): Promise<boolean> => {
  if (!dir || !dir.startsWith('/')) return false
  try {
    await mkdir(dir).catch(() => {})
    const testFile = `${dir}/.lxm_write_test`
    await writeFile(testFile, '')
    await unlink(testFile).catch(() => {})
    return true
  } catch {
    return false
  }
}

const persist = (immediate = false) => {
  if (persistTimer != null) {
    clearTimeout(persistTimer)
    persistTimer = null
  }
  const write = () => { void saveData(DOWNLOAD_TASKS_KEY, tasks) }
  if (immediate) write()
  else persistTimer = setTimeout(write, 800)
}

const updateTask = (id: string, patch: Partial<DownloadTask>, immediate = false) => {
  let changed = false
  tasks = tasks.map(task => {
    if (task.id != id) return task
    changed = true
    return { ...task, ...patch }
  })
  if (!changed) return
  emit()
  persist(immediate)
}

/** 按设置里的命名格式生成文件名，并避开同名任务 */
const buildFileName = (musicInfo: LX.Music.MusicInfoOnline, quality: LX.Quality) => {
  const name = filterFileName(musicInfo.name || 'unknown') || 'unknown'
  const singer = filterFileName(musicInfo.singer || 'unknown') || 'unknown'
  let base: string
  switch (settingState.setting['download.fileName']) {
    case '歌手 - 歌名': base = `${singer} - ${name}`; break
    case '歌名': base = name; break
    default: base = `${name} - ${singer}`; break
  }
  const ext = qualityFileExt(quality)
  let fileName = `${base}.${ext}`
  let i = 2
  while (tasks.some(task => task.fileName == fileName)) {
    fileName = `${base} (${i++}).${ext}`
  }
  return fileName
}

/** 等待当前下载真正停下来（RNFS stopDownload 后 promise 通常会 reject），避免边写边删 */
const waitActiveJob = async() => {
  if (!activeJobPromise) return
  const job = activeJobPromise
  await Promise.race([
    job.catch(() => {}),
    new Promise<void>(resolve => { setTimeout(resolve, 2500) }),
  ])
}

const taskAlive = (id: string) => tasks.some(task => task.id == id)
const isCancelled = (id: string) => cancelledIds.has(id) || !taskAlive(id)

/**
 * 音源可能无视请求档位、直接返回低品质 URL（实测选「臻品母带」下到 128K）。
 * 用实际字节数与这首歌各档位的真实大小比对，找出最接近的一档作为实际音质；
 * 只有当差距明显（小于所选档位预期的 60%）才判定为降级，避免误判。
 */
const detectActualQuality = (
  musicInfo: LX.Music.MusicInfoOnline,
  selected: LX.Quality,
  expectedSize: number | null | undefined,
  actualBytes: number,
): { quality: LX.Quality, downgraded: boolean } => {
  if (!actualBytes || !expectedSize || actualBytes >= expectedSize * 0.6) {
    return { quality: selected, downgraded: false }
  }
  const candidates: Array<{ quality: LX.Quality, bytes: number }> = []
  const meta = musicInfo.meta as LX.Music.MusicInfoMeta_online
  const qualitys = Array.isArray(meta.qualitys) ? meta.qualitys : []
  for (const item of qualitys) {
    const bytes = item?.size ? parseSizeText(item.size) : null
    if (bytes) candidates.push({ quality: normalizeQuality(String(item.type)), bytes })
  }
  if (!candidates.length) return { quality: selected, downgraded: true }
  let best = candidates[0]
  for (const item of candidates) {
    if (Math.abs(item.bytes - actualBytes) < Math.abs(best.bytes - actualBytes)) best = item
  }
  return { quality: best.quality, downgraded: true }
}

/** 降级后按实际音质修正扩展名，避免 mp3 数据却叫 .flac 导致播放器识别错误 */
const fixDowngradedFileName = async(task: DownloadTask, quality: LX.Quality): Promise<string> => {
  const dot = task.filePath.lastIndexOf('.')
  const base = dot > 0 ? task.filePath.substring(0, dot) : task.filePath
  const ext = qualityFileExt(quality)
  let target = `${base}.${ext}`
  let i = 2
  while (target != task.filePath && await existsFile(target).catch(() => false)) {
    target = `${base} (${i++}).${ext}`
  }
  if (target == task.filePath) return task.filePath
  try {
    await moveFile(task.filePath, target)
    return target
  } catch {
    return task.filePath
  }
}

const startDownload = async(task: DownloadTask) => {
  updateTask(task.id, { status: 'downloading', error: '' }, true)
  try {
    // 任务记录的是完整路径，用它的父目录，避免中途改了下载位置导致写不进去
    const parent = task.filePath.substring(0, task.filePath.lastIndexOf('/'))
    await mkdir(parent).catch(() => {})
    const url = await getMusicUrl({
      musicInfo: task.musicInfo,
      quality: resolveRequestQuality(task.musicInfo, task.quality, task.requestQuality),
      isRefresh: true,
    })
    if (!url) throw new Error('empty url')
    // 取 URL 期间任务可能已被移除，这时不能再发起写盘
    if (isCancelled(task.id)) {
      await unlink(task.filePath).catch(() => {})
      return
    }

    let lastWritten = 0
    let lastAt = Date.now()
    const job = downloadFile(url, task.filePath, {
      progressInterval: 300,
      begin: res => { updateTask(task.id, { total: res.contentLength }) },
      progress: res => {
        const now = Date.now()
        const seconds = (now - lastAt) / 1000
        const speed = seconds > 0 ? (res.bytesWritten - lastWritten) / seconds : 0
        lastWritten = res.bytesWritten
        lastAt = now
        updateTask(task.id, {
          downloaded: res.bytesWritten,
          total: res.contentLength || task.total,
          speed: speed > 0 ? `${sizeFormate(speed)}/s` : '',
        })
      },
    })
    activeJobId = job.jobId
    activeTaskId = task.id
    const promise = job.promise
    activeJobPromise = promise
    const result = await promise
    activeJobId = null
    activeTaskId = null
    activeJobPromise = null
    // 确认弹窗期间下载完成、用户随后点了移除：这里必须删文件且不进「已完成」
    if (isCancelled(task.id)) {
      await unlink(task.filePath).catch(() => {})
      return
    }
    if (result.statusCode != 200) throw new Error(`HTTP ${result.statusCode}`)
    const bytesWritten = result.bytesWritten || task.total
    const detected = detectActualQuality(task.musicInfo, task.quality, task.expectedSize, bytesWritten)
    const finalPath = detected.downgraded
      ? await fixDowngradedFileName(task, detected.quality)
      : task.filePath
    updateTask(task.id, {
      status: 'completed',
      downloaded: bytesWritten,
      total: bytesWritten,
      speed: '',
      error: '',
      // 音源实际给的是低品质时，把界面上的音质标签与扩展名都改成真实档位
      quality: detected.quality,
      downgraded: detected.downgraded,
      filePath: finalPath,
      fileName: finalPath.substring(finalPath.lastIndexOf('/') + 1),
      metadataStatus: emptyMetadataStatus(),
    }, true)
    toast(global.i18n.t('download_toast_done', { name: task.musicInfo.name }), 'short')
    if (detected.downgraded) {
      toast(global.i18n.t('download_toast_downgraded', { quality: global.i18n.t(qualityLabelKey(detected.quality)) }), 'long')
    }

    // 标签 / 封面 / 歌词嵌入：失败不影响已完成的下载，状态逐项回写到任务
    void embedDownloadMetadata(finalPath, task.musicInfo, status => {
      if (!taskAlive(task.id)) return
      updateTask(task.id, { metadataStatus: status }, true)
    })
  } catch (err: any) {
    activeJobId = null
    activeTaskId = null
    activeJobPromise = null
    if (isCancelled(task.id)) {
      await unlink(task.filePath).catch(() => {})
      return
    }
    const current = tasks.find(item => item.id == task.id)
    // 主动暂停 / 移除时状态已被改掉，不要覆盖成失败
    if (!current || current.status == 'paused' || current.status == 'completed') return
    updateTask(task.id, {
      status: 'error',
      speed: '',
      error: String(err?.message ?? err).substring(0, 120),
    }, true)
    toast(global.i18n.t('download_toast_failed', { name: task.musicInfo.name }), 'long')
  }
}

/** 串行队列：一次只下一个，避免车机等低端设备同时开多个连接 */
const processQueue = async() => {
  if (busy) return
  const next = tasks.find(task => task.status == 'waiting')
  if (!next) return
  busy = true
  try {
    await startDownload(next)
  } finally {
    // 串行队列靠单线程 JS 保证：finally 里不会有第二个任务同时进入
    // eslint-disable-next-line require-atomic-updates
    busy = false
    void processQueue()
  }
}

export const addDownloadTask = (
  musicInfo: LX.Music.MusicInfoOnline,
  quality: LX.Quality,
  requestQuality?: LX.Quality,
  expectedSize?: number | null,
) => {
  const id = `${musicInfo.id}_${quality}`
  if (tasks.some(task => task.id == id)) {
    toast(global.i18n.t('download_toast_added'), 'short')
    return
  }
  const fileName = buildFileName(musicInfo, quality)
  const task: DownloadTask = {
    id,
    musicInfo,
    quality,
    requestQuality,
    expectedSize: expectedSize ?? null,
    metadataStatus: emptyMetadataStatus(),
    fileName,
    filePath: `${getDownloadDir()}/${fileName}`,
    status: 'waiting',
    downloaded: 0,
    total: 0,
    speed: '',
    error: '',
    createdAt: Date.now(),
  }
  tasks = [task, ...tasks]
  emit()
  persist(true)
  toast(global.i18n.t('download_toast_added'), 'short')
  void processQueue()
}

export interface BatchDownloadItem {
  musicInfo: LX.Music.MusicInfoOnline
  quality: LX.Quality
  requestQuality?: LX.Quality
  expectedSize?: number | null
}

/**
 * 批量加入下载队列。
 * 循环调用 addDownloadTask 会产生 N 次 toast、N 次即时持久化与 N 次队列调度，
 * 这里合并为一次写入 / 一次通知 / 一次启动，并跳过队列里已存在的重复任务。
 * 返回真正加入的数量。
 */
export const addDownloadTasks = (items: BatchDownloadItem[]): number => {
  const added: DownloadTask[] = []
  let duplicated = 0
  const now = Date.now()
  for (const item of items) {
    const id = `${item.musicInfo.id}_${item.quality}`
    if (tasks.some(task => task.id == id) || added.some(task => task.id == id)) {
      duplicated++
      continue
    }
    const fileName = buildFileName(item.musicInfo, item.quality)
    added.push({
      id,
      musicInfo: item.musicInfo,
      quality: item.quality,
      requestQuality: item.requestQuality,
      expectedSize: item.expectedSize ?? null,
      metadataStatus: emptyMetadataStatus(),
      fileName,
      filePath: `${getDownloadDir()}/${fileName}`,
      status: 'waiting',
      downloaded: 0,
      total: 0,
      speed: '',
      error: '',
      createdAt: now + added.length,
    })
  }
  if (!added.length) {
    toast(global.i18n.t('download_batch_all_duplicated'), 'short')
    return 0
  }
  tasks = [...added, ...tasks]
  emit()
  persist(true)
  void processQueue()
  toast(global.i18n.t('download_toast_batch_added', { num: added.length, skipped: duplicated }), 'short')
  return added.length
}

export const pauseDownloadTask = (id: string) => {
  if (activeTaskId == id && activeJobId != null) stopDownload(activeJobId)
  updateTask(id, { status: 'paused', speed: '' }, true)
}

export const resumeDownloadTask = (id: string) => {
  updateTask(id, { status: 'waiting', error: '' }, true)
  void processQueue()
}

/**
 * 移除单个任务。
 * deleteFile 为 true 时删除文件；下载中 / 等待 / 失败的任务一律删文件，
 * 避免留下半截缓存（这是用户反馈的主要问题）。
 */
export const removeDownloadTask = async(id: string, deleteFile = false) => {
  const task = tasks.find(item => item.id == id)
  if (!task) return
  const shouldDelete = deleteFile || task.status != 'completed'
  const isActive = activeTaskId == id && activeJobId != null
  cancelledIds.add(id)
  if (isActive) stopDownload(activeJobId!)
  tasks = tasks.filter(item => item.id != id)
  emit()
  persist(true)
  if (isActive) await waitActiveJob()
  if (shouldDelete) await unlink(task.filePath).catch(() => {})
  cancelledIds.delete(id)
  void processQueue()
}

/** 批量移除（已完成页多选 / 清空已完成） */
export const removeDownloadTasks = async(ids: string[], deleteFile: boolean) => {
  const idSet = new Set(ids)
  const removed = tasks.filter(task => idSet.has(task.id))
  if (!removed.length) return
  const activeRemoved = removed.some(task => task.id == activeTaskId)
  for (const task of removed) cancelledIds.add(task.id)
  if (activeRemoved && activeJobId != null) stopDownload(activeJobId)
  tasks = tasks.filter(task => !idSet.has(task.id))
  emit()
  persist(true)
  if (activeRemoved) await waitActiveJob()
  for (const task of removed) {
    if (deleteFile || task.status != 'completed') await unlink(task.filePath).catch(() => {})
    cancelledIds.delete(task.id)
  }
  void processQueue()
}

export const clearCompletedTasks = async(deleteFile = false) => {
  const ids = tasks.filter(task => task.status == 'completed').map(task => task.id)
  await removeDownloadTasks(ids, deleteFile)
}

/** 重新写入标签 / 封面 / 歌词（已完成任务在元数据失败时可手动重试） */
export const retryDownloadMetadata = async(id: string) => {
  const task = tasks.find(item => item.id == id)
  if (!task || task.status != 'completed') return
  updateTask(id, { metadataStatus: emptyMetadataStatus() }, true)
  void embedDownloadMetadata(task.filePath, task.musicInfo, status => {
    if (!taskAlive(id)) return
    updateTask(id, { metadataStatus: status }, true)
  })
}

/** 已完成任务直接按本地文件播放，走本地会话以保证车机原生内核也能出声 */
export const playDownloadedTask = (task: DownloadTask) => {
  const info = task.musicInfo
  const song: LX.Music.MusicInfoLocal = {
    id: info.id,
    name: info.name,
    singer: info.singer,
    source: 'local',
    interval: info.interval,
    meta: {
      songId: task.filePath,
      albumName: info.meta.albumName ?? '',
      filePath: task.filePath,
      ext: task.fileName.split('.').pop() ?? 'mp3',
      picUrl: info.meta.picUrl ?? '',
      fromLocalLibrary: true,
    },
  }
  // 按需加载播放器模块：core/download 会在应用初始化早期被 dataInit 引入，
  // 静态 import 会连带拉起整个播放器链路，可能影响启动顺序。
  void import('@/core/player/player').then(({ playLocalSessionIndex }) => {
    startLocalSession([song], 0, false)
    void playLocalSessionIndex(0)
  })
}

/** 应用启动时恢复任务；上次进程里没下完的转成「已暂停」，由用户手动继续 */
export const initDownloadTasks = async() => {
  if (initialized) return
  initialized = true
  const [saved, savedDir] = await Promise.all([
    getData<DownloadTask[]>(DOWNLOAD_TASKS_KEY).catch(() => null),
    getData<string>(DOWNLOAD_DIR_KEY).catch(() => null),
  ])
  if (typeof savedDir == 'string' && savedDir.startsWith('/')) downloadDir = savedDir
  if (Array.isArray(saved)) {
    tasks = saved
      .filter(task => task?.id && task.musicInfo && task.filePath)
      .map(task => ({
        ...task,
        // 旧任务没有 requestQuality / 元数据状态时补默认值，兼容已存数据
        status: (task.status == 'downloading' || task.status == 'waiting' ? 'paused' : task.status) as DownloadStatus,
        speed: '',
        expectedSize: task.expectedSize ?? null,
        metadataStatus: task.metadataStatus ?? emptyMetadataStatus(),
      }))
  }
  emit()
  void processQueue()
}
