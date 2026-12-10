/** 本地音乐库持久化 key（独立前缀，避免与上游数据冲突，方便后续同步） */
export const LOCAL_MUSIC_DATA_KEY = '@local_music_library_v1'

/**
 * 音频扩展名白名单。
 * 不能只依赖 mimeType：U 盘/部分厂商 DocumentsProvider 返回的 mimeType 常为空或 application/octet-stream。
 */
export const AUDIO_EXTENSIONS = [
  'mp3', 'flac', 'ape', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus',
  'wma', 'aiff', 'aif', 'aifc', 'dsf', 'dff', 'mp2', 'mp1', 'mpga',
  'mka', 'amr', '3gp', 'm4b', 'wv', 'tta', 'tak', 'mpc', 'alac', 'mid', 'midi',
]

export const getExtension = (name: string): string => {
  const index = (name ?? '').lastIndexOf('.')
  return index > 0 ? name.substring(index + 1).toLowerCase() : ''
}

/** 扫描时跳过的目录（避免无意义遍历、符号链接循环和系统目录） */
export const SKIP_DIR_NAMES = new Set([
  'android', 'lost.dir', '.thumbnails', '.trash', '.recycle',
  'system_volume_information', '$recycle.bin', 'autonavidata', 'dcim',
])

/**
 * 扫描硬上限。
 * 目的：低内存设备（尤其 Android 5.1 / API 22）不会因为一次扫描构造海量对象而 OOM/ANR。
 * 这些值只影响「一次扫描最多处理多少」，不影响已扫描到的歌曲播放。
 */
export const SCAN_LIMITS = {
  maxDepth: 6,
  maxDirs: 300,
  maxFiles: 2000,
  maxEntriesPerDir: 2000,
  /** 元数据补齐的并发数（分支项目用的 5 并发 + 递归，在低版本上容易打爆线程池） */
  metadataBatch: 2,
} as const
