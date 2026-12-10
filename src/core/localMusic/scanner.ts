import { readDir, type FileType } from '@/utils/fs'
import { AUDIO_EXTENSIONS, getExtension, SCAN_LIMITS, SKIP_DIR_NAMES } from './constants'

export interface ScanProgress {
  dirs: number
  files: number
  current: string
}

export interface ScanResult {
  files: FileType[]
  errors: string[]
  /** 是否因为达到上限而提前结束 */
  truncated: boolean
  /** 本次扫描遍历的目录数，供多路径时累计进度 */
  dirs: number
}

export interface ScanTask {
  cancelled: boolean
}

export interface ScanOptions {
  task?: ScanTask
  onProgress?: (progress: ScanProgress) => void
  maxDepth?: number
  maxDirs?: number
  maxFiles?: number
}

/** 每处理完一个目录主动让出 JS 线程，避免长时间阻塞 UI 造成「卡死」 */
export const yieldToJS = () => new Promise<void>(resolve => { setTimeout(resolve, 0) })

export const isAudioFile = (file: FileType): boolean => {
  if (!file || file.isDirectory) return false
  if (AUDIO_EXTENSIONS.includes(getExtension(file.name))) return true
  return typeof file.mimeType == 'string' && file.mimeType.startsWith('audio/')
}

const getErrorMessage = (err: unknown): string => {
  if (err instanceof Error) return err.message
  return String(err)
}

/**
 * 受控的目录扫描（BFS，非递归）。
 *
 * 与参考分支的差异（针对 Android 5.1 上「选择路径扫描卡死崩溃」）：
 *  - 不递归：用有限队列 + 深度/目录数/文件数三重上限，杜绝无限递归与栈溢出；
 *  - 每个目录的 readDir 单独 try/catch，失败只记录并跳过，不中断整个扫描；
 *  - 立即过滤条目，不把整棵目录树缓存到内存；
 *  - 每目录 await 让出事件循环，UI 全程可响应、可取消；
 *  - 全程不使用 Array.prototype.at 等无 polyfill 的 API。
 */
export const scanDirectory = async(root: string, options: ScanOptions = {}): Promise<ScanResult> => {
  const maxDepth = options.maxDepth ?? SCAN_LIMITS.maxDepth
  const maxDirs = options.maxDirs ?? SCAN_LIMITS.maxDirs
  const maxFiles = options.maxFiles ?? SCAN_LIMITS.maxFiles
  const maxEntries = SCAN_LIMITS.maxEntriesPerDir

  const queue: Array<{ path: string, depth: number }> = [{ path: root, depth: 0 }]
  const visited = new Set<string>()
  const files: FileType[] = []
  const errors: string[] = []
  let dirs = 0
  let truncated = false

  while (queue.length) {
    if (options.task?.cancelled) break
    if (dirs >= maxDirs || files.length >= maxFiles) {
      truncated = true
      break
    }

    const current = queue.shift()!
    if (!current.path || visited.has(current.path)) continue
    visited.add(current.path)
    if (current.depth > maxDepth) continue
    dirs++

    try {
      options.onProgress?.({ dirs, files: files.length, current: current.path })
    } catch { /* 进度回调异常不应影响扫描 */ }

    let entries: FileType[] = []
    try {
      const result = await readDir(current.path)
      if (Array.isArray(result)) entries = result
    } catch (err) {
      errors.push(`${current.path}: ${getErrorMessage(err)}`)
      await yieldToJS()
      continue
    }

    if (entries.length > maxEntries) truncated = true
    const limited = entries.length > maxEntries ? entries.slice(0, maxEntries) : entries

    for (const entry of limited) {
      if (options.task?.cancelled) break
      if (files.length >= maxFiles) {
        truncated = true
        break
      }
      try {
        if (entry.isDirectory) {
          const name = (entry.name ?? '').toLowerCase()
          if (name.startsWith('.') || SKIP_DIR_NAMES.has(name)) continue
          if (current.depth + 1 <= maxDepth && entry.path) {
            queue.push({ path: entry.path, depth: current.depth + 1 })
          }
        } else if (isAudioFile(entry)) {
          files.push(entry)
        }
      } catch { /* 跳过异常条目 */ }
    }

    // 目录处理完后再上报一次：目录开始时的那次只反映「之前」找到的歌曲数，
    // 如果歌曲都集中在唯一目录里，进度会一直显示 0 首，直到扫描结束才突然有结果。
    try {
      options.onProgress?.({ dirs, files: files.length, current: current.path })
    } catch { /* 进度回调异常不应影响扫描 */ }

    await yieldToJS()
  }

  return { files, errors, truncated, dirs }
}
