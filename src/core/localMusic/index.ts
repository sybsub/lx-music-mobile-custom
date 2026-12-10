import { useSyncExternalStore } from 'react'
import { getData, saveData } from '@/plugins/storage'
import { readMetadata, type MusicMetadataFull } from '@/utils/localMediaMetadata'
import { unlink, type FileType } from '@/utils/fs'
import { formatPlayTime2 } from '@/utils'
import { log } from '@/utils/log'
import { toast } from '@/utils/tools'
import { LIST_IDS } from '@/config/constant'
import { addTempPlayList } from '@/core/player/tempPlayList'
import { playNext } from '@/core/player/player'
import playerState from '@/store/player/state'
import { LOCAL_MUSIC_DATA_KEY, SCAN_LIMITS } from './constants'
import { scanDirectory, yieldToJS, type ScanProgress, type ScanTask } from './scanner'

export type { StoragePath, StoragePathKind } from './paths'
export { discoverStoragePaths, selectStorageFolder, validatePath } from './paths'
export { loadHiddenPaths, getHiddenPaths, hideCandidatePath, restoreHiddenPaths } from './hiddenPaths'

export interface LocalMusicState {
  paths: string[]
  songs: LX.Music.MusicInfoLocal[]
  scanning: boolean
  progress: ScanProgress
}

const initialState: LocalMusicState = {
  paths: [],
  songs: [],
  scanning: false,
  progress: { dirs: 0, files: 0, current: '' },
}

let state: LocalMusicState = initialState
const listeners = new Set<() => void>()
const emit = () => { listeners.forEach(listener => listener()) }
const setState = (patch: Partial<LocalMusicState>) => {
  state = { ...state, ...patch }
  emit()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const getSnapshot = () => state
const getServerSnapshot = () => initialState

/** 页面使用的状态 hook（React 18 useSyncExternalStore） */
export const useLocalMusicState = (): LocalMusicState => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

// 搜索关键词由顶部标题栏的输入框和歌曲列表共享
let keyword = ''
const keywordListeners = new Set<() => void>()
const emitKeyword = () => { for (const listener of keywordListeners) listener() }
const subscribeKeyword = (listener: () => void) => {
  keywordListeners.add(listener)
  return () => { keywordListeners.delete(listener) }
}

/** 顶部标题栏搜索框 + 歌曲列表共用的关键词 */
export const useLocalMusicKeyword = (): string => useSyncExternalStore(subscribeKeyword, () => keyword, () => '')
export const setLocalMusicKeyword = (value: string) => {
  if (keyword == value) return
  keyword = value
  emitKeyword()
}

const buildSongByFile = (file: FileType): LX.Music.MusicInfoLocal => {
  const index = (file.name ?? '').lastIndexOf('.')
  const name = index > 0 ? file.name.substring(0, index) : (file.name ?? file.path)
  return {
    id: file.path,
    name,
    singer: '',
    source: 'local',
    interval: null,
    meta: {
      albumName: '',
      filePath: file.path,
      songId: file.path,
      picUrl: '',
      ext: index > 0 ? file.name.substring(index + 1) : '',
      fromLocalLibrary: true,
    },
  }
}

const buildSongByMetadata = (filePath: string, metadata: MusicMetadataFull): LX.Music.MusicInfoLocal => ({
  id: filePath,
  name: metadata.name,
  singer: metadata.singer,
  source: 'local',
  interval: formatPlayTime2(metadata.interval),
  meta: {
    albumName: metadata.albumName,
    filePath,
    songId: filePath,
    picUrl: '',
    ext: metadata.ext,
    fromLocalLibrary: true,
  },
})

const persist = () => {
  void saveData(LOCAL_MUSIC_DATA_KEY, { paths: state.paths, songs: state.songs }).catch((err: any) => {
    log.warn('[localMusic] save library failed: ' + (err?.message ?? String(err)))
  })
}

let initialized = false
/** 懒加载：页面首次打开时读取本地音乐库，不占用启动流程 */
export const initLocalMusic = async() => {
  if (initialized) return
  initialized = true
  try {
    const data = await getData<{ paths?: string[], songs?: LX.Music.MusicInfoLocal[] }>(LOCAL_MUSIC_DATA_KEY)
    if (!data) return
    setState({
      paths: Array.isArray(data.paths) ? data.paths : [],
      // 兼容旧版本已落库的歌曲：补上标记，避免播放时掉进在线兜底
      songs: Array.isArray(data.songs)
        ? data.songs.filter(s => s && s.source == 'local').map(s => ({
            ...s,
            meta: { ...s.meta, fromLocalLibrary: true },
          }))
        : [],
    })
  } catch (err: any) {
    log.warn('[localMusic] load library failed: ' + (err?.message ?? String(err)))
  }
}

export const addLocalMusicPath = (path: string) => {
  if (!path || state.paths.includes(path)) return false
  setState({ paths: [...state.paths, path] })
  persist()
  return true
}

export const removeLocalMusicPath = (path: string) => {
  setState({ paths: state.paths.filter(p => p !== path) })
  persist()
}

/** 清除全部已添加的扫描目录（已扫描到的歌曲列表保留） */
export const removeAllLocalMusicPaths = () => {
  if (!state.paths.length) return
  setState({ paths: [], progress: { dirs: 0, files: 0, current: '' } })
  persist()
}

export const clearLocalMusicSongs = () => {
  if (state.scanning) return
  setState({ songs: [], progress: { dirs: 0, files: 0, current: '' } })
  persist()
}

export interface RemoveLocalSongsResult {
  removed: LX.Music.MusicInfoLocal[]
  remaining: LX.Music.MusicInfoLocal[]
  /** deleteFiles 时删除存储文件失败的数量（SAF 未授权等） */
  failedFiles: number
}

/**
 * 多选删除：只从列表移除，或连同存储中的文件一起删除。
 * 删除文件失败不影响列表移除，但会通过 failedFiles 上报以便提示。
 */
export const removeLocalMusicSongs = async(ids: string[], deleteFiles: boolean): Promise<RemoveLocalSongsResult> => {
  const idSet = new Set(ids)
  const removed = state.songs.filter(song => idSet.has(song.id))
  const remaining = state.songs.filter(song => !idSet.has(song.id))
  let failedFiles = 0
  if (deleteFiles) {
    for (const song of removed) {
      try {
        await unlink(song.meta.filePath)
      } catch (err: any) {
        failedFiles++
        log.warn('[localMusic] delete file failed: ' + song.meta.filePath + ' ' + (err?.message ?? String(err)))
      }
    }
  }
  setState({ songs: remaining })
  persist()
  return { removed, remaining, failedFiles }
}

let currentTask: ScanTask | null = null

export const cancelScan = () => {
  if (currentTask) currentTask.cancelled = true
}

/**
 * 低并发补齐元数据。
 * 每个文件独立 catch：某个损坏/U 盘文件读不出标签时保留文件名占位，不影响其它歌曲，
 * 也不会像分支项目那样因为一个异常让整条扫描链永久停在「加载中」。
 */
const fillMetadata = async(files: FileType[], task: ScanTask) => {
  const batchSize = SCAN_LIMITS.metadataBatch
  for (let i = 0; i < files.length; i += batchSize) {
    if (task.cancelled) break
    const batch = files.slice(i, i + batchSize)
    const results = await Promise.all(batch.map(async file => {
      try {
        const info = await readMetadata(file.path)
        return info ? buildSongByMetadata(file.path, info) : null
      } catch {
        return null
      }
    }))
    const updates = new Map<string, LX.Music.MusicInfoLocal>()
    results.forEach((info, index) => {
      if (info) updates.set(batch[index].path, info)
    })
    if (updates.size) {
      setState({ songs: state.songs.map(song => updates.get(song.id) ?? song) })
    }
    // 定期持久化，扫描中途被杀/退出也不会丢失已解析结果
    if (i % 20 === 0) persist()
    await yieldToJS()
  }
  persist()
}

/** 扫描已添加的所有目录（含 USB U 盘 / SAF 授权目录） */
export const scanLocalMusic = async() => {
  if (state.scanning) return
  if (!state.paths.length) {
    toast(global.i18n.t('local_music_no_path_tip'), 'long')
    return
  }

  const task: ScanTask = { cancelled: false }
  currentTask = task
  setState({ scanning: true, progress: { dirs: 0, files: 0, current: '' } })

  const allFiles: FileType[] = []
  const errors: string[] = []
  let truncated = false
  // scanDirectory 的计数是单个路径内的，多个路径要累计后才是全局进度
  let totalDirs = 0
  let totalFound = 0

  try {
    for (const path of state.paths) {
      if (task.cancelled) break
      const result = await scanDirectory(path, {
        task,
        onProgress: progress => {
          setState({
            progress: {
              dirs: totalDirs + progress.dirs,
              files: totalFound + progress.files,
              current: progress.current,
            },
          })
        },
      })
      totalDirs += result.dirs
      totalFound += result.files.length
      allFiles.push(...result.files)
      errors.push(...result.errors)
      truncated = truncated || result.truncated
    }

    // 按路径去重（同一个 U 盘可能被多种方式发现）
    const unique = new Map<string, FileType>()
    for (const file of allFiles) if (!unique.has(file.path)) unique.set(file.path, file)
    const files = Array.from(unique.values())

    // 先用文件名占位，立即展示列表，用户不必等元数据解析完
    setState({ songs: files.map(buildSongByFile) })
    if (files.length) await fillMetadata(files, task)

    if (errors.length) log.warn('[localMusic] scan errors:\n' + errors.slice(0, 20).join('\n'))
    const resultKey = task.cancelled
      ? 'local_music_scan_cancelled'
      : truncated ? 'local_music_scan_result_limited' : 'local_music_scan_result'
    toast(global.i18n.t(resultKey, { total: files.length, failed: errors.length }), 'long')
  } catch (err: any) {
    log.error('[localMusic] scan failed: ' + (err?.stack ?? String(err)))
    toast(global.i18n.t('local_music_scan_failed', { message: err?.message ?? String(err) }), 'long')
  } finally {
    // 无论成功、失败、取消，都必须复位状态，避免 UI 永久「加载中」
    currentTask = null
    setState({ scanning: false })
    persist()
  }
}

/** 播放单曲：复用项目已有的本地音乐播放链路（source: 'local'） */
export const playLocalMusic = (song: LX.Music.MusicInfoLocal) => {
  const isPlaying = !!playerState.playMusicInfo.musicInfo
  addTempPlayList([{ listId: LIST_IDS.PLAY_LATER, musicInfo: song, isTop: true }])
  if (isPlaying) void playNext()
}

/** 播放当前列表全部歌曲 */
export const playAllLocalMusic = (songs: LX.Music.MusicInfoLocal[]) => {
  if (!songs.length) return
  const isPlaying = !!playerState.playMusicInfo.musicInfo
  addTempPlayList(songs.map(song => ({ listId: LIST_IDS.PLAY_LATER, musicInfo: song, isTop: false })))
  if (isPlaying) void playNext()
}
