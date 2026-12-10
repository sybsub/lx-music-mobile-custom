import { Platform } from 'react-native'
import { APP_PROVIDER_NAME } from '@/config/constant'
import {
  copyFile,
  existsFile,
  mkdir,
  readDir,
  stat,
  temporaryDirectoryPath,
  unlink,
  type FileType,
} from '@/utils/fs'
import { getMediaStoreAudioUri } from '@/utils/mediaStore'
import { getLocalStreamUrl, getLocalAudioContentUri, probeLocalAudioContentUri } from '@/utils/localStream'
import { toFileUri } from '@/utils/music'
import { log } from '@/utils/log'

const CACHE_DIR = `${temporaryDirectoryPath}/lxm_usb_playback`
/** file_paths.xml 已配置 <cache-path name="cache" path="/" />，缓存目录可直接用 content:// 提供 */
const CACHE_URI_PREFIX = `content://${APP_PROVIDER_NAME}/cache/lxm_usb_playback/`

/**
 * 按设备版本决定：只有 API 22 及以下（Media3 对 U 盘数据源支持不完整）
 * 才需要 MediaStore / 私有缓存这类兜底；Android 6.0+ 直接走 file:// 直连。
 * 低版本用户在播放设置里把内核切回 Media3 时同样需要这些兜底。
 */
const LOW_API = Platform.OS == 'android' && Number(Platform.Version) <= 22

const hashPath = (path: string): string => {
  let hash = 5381
  for (let i = 0; i < path.length; i++) hash = ((hash << 5) + hash + path.charCodeAt(i)) | 0
  return (hash >>> 0).toString(36)
}

/** 只保留文件名里的安全字符，避免拼进 content:// URI 后需要转义 */
const getExtension = (path: string): string => {
  const name = path.substring(path.lastIndexOf('/') + 1)
  const index = name.lastIndexOf('.')
  return index > 0 ? name.substring(index).replace(/[^a-zA-Z0-9.]/g, '').substring(0, 10) : ''
}

/** 只保留当前这一首；Linux 允许删除仍被打开的文件，不会打断上一首的收尾 */
const cleanup = async(keep: string) => {
  const entries = await readDir(CACHE_DIR).catch(() => [] as FileType[])
  for (const entry of entries) {
    if (!entry.path || entry.isDirectory || entry.path == keep) continue
    void unlink(entry.path).catch(() => {})
  }
}

/**
 * 兜底：把单曲复制到应用私有缓存，用本 app 的 FileProvider 以 content:// 提供。
 * 仅在系统 MediaStore 没索引到该 U 盘文件时才会走到，正常情况下零写入。
 */
const copyToPrivateCache = async(filePath: string): Promise<string | null> => {
  const fileName = `${hashPath(filePath)}${getExtension(filePath)}`
  const target = `${CACHE_DIR}/${fileName}`
  try {
    const cached = await stat(target).catch(() => null)
    if (!cached || cached.size <= 0) {
      await mkdir(CACHE_DIR).catch(() => {})
      // 复制走 FileInputStream/FileOutputStream 顺序流，不要求 U 盘支持随机读
      await copyFile(filePath, target)
      const copied = await stat(target).catch(() => null)
      if (!copied || copied.size <= 0) return null
    }
    void cleanup(target)
    return CACHE_URI_PREFIX + fileName
  } catch (err: any) {
    log.warn('[localMusic] usb playback cache failed: ' + (err?.message ?? String(err)))
    return null
  }
}

/**
 * 解析「本地音乐」页面歌曲的播放地址。
 *
 * 返回 null 表示本地文件确实读不到（U 盘被拔 / 文件被删），由 getMusicUrl
 * 继续走在线兜底去联网找歌；歌词、封面本来也保持联网匹配。
 * **本地播放与联网查找是两条并存的路，不是二选一。**
 *
 * 主路径是 App 自建 ContentProvider 的 content:// URI（所有 Android 版本一致）。
 * 依据诊断对比：手机（SDK 36）能播的歌曲播放 URL 正是 content://... 走
 * ContentDataSource；车机没有系统 ExternalStorageProvider，而回环 HTTP
 * 虽能 fetch 通，播放器的 HttpURLConnection 却读不到（车机代理等）。
 * 自建 provider 让车机也走与手机成功案例相同的分支：不碰网络栈、
 * 直接对 U 盘文件返回 FD、零写入、不占内部存储。
 *
 * 文件不存在时返回 null，由 getMusicUrl 走「文件丢失 → 联网找歌」的兜底
 * （歌词/封面也仍联网）。
 */
export const resolveLocalPlaybackUrl = async(filePath: string): Promise<string | null> => {
  if (!filePath) return null
  if (filePath.startsWith('content://')) {
    /**
     * SAF 授权路径会随 U 盘拔出 / 文件删除而失效。之前无条件原样返回，
     * 播放器拿到失效 URI 后直接报「Failed to determine if ... is child of ...」
     * 并 5 秒切歌，根本走不到在线兜底。这里先探测一次，失效就返回 null。
     */
    const probe = await probeLocalAudioContentUri(filePath)
    if (probe === null) return filePath // 设备无探测能力时保守沿用原行为
    return probe >= 0 ? filePath : null
  }
  // file:// 由播放器直接读，ContentResolver 的探测不适用于该 scheme
  if (filePath.startsWith('file://')) return filePath

  // 主路径：与手机成功案例相同的 content:// + ContentDataSource 分支
  const contentUri = await getLocalAudioContentUri(filePath)
  if (contentUri) return contentUri

  // 兜底 1：回环 HTTP 流（provider 不可用时，例如老包缺组件）
  const streamUrl = await getLocalStreamUrl(filePath)
  if (streamUrl) return streamUrl

  // 兜底 2：原来的本地方案
  if (LOW_API) {
    const mediaUri = await getMediaStoreAudioUri(filePath)
    if (mediaUri) return mediaUri
    return await copyToPrivateCache(filePath)
  }

  const exists = await existsFile(filePath).catch(() => false)
  return exists ? toFileUri(filePath) : null
}
