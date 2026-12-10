import {
  externalStorageDirectoryPath,
  getExternalStoragePaths,
  getManagedFolders,
  readDir,
  selectManagedFolder,
  stat,
  type FileType,
} from '@/utils/fs'

export type StoragePathKind = 'internal' | 'external' | 'saf' | 'manual'

export interface StoragePath {
  path: string
  kind: StoragePathKind
  label: string
}

const safeCall = async<T>(promise: Promise<T>, fallback: T): Promise<T> => {
  try {
    return await promise
  } catch {
    return fallback
  }
}

/**
 * 通过系统文档选择器（SAF）选择一个目录（U 盘 / 外置 SD 卡 / 任意文件夹）。
 * SAF 从 Android 5.0 (API 21) 起可用，是 Android 11+ 访问 U 盘最可靠的方式，
 * 不依赖 READ/WRITE_EXTERNAL_STORAGE 运行时权限，也不会触发旧版文件系统的权限问题。
 */
export const selectStorageFolder = async(): Promise<string | null> => {
  const dir = await selectManagedFolder(true)
  return dir?.path ?? null
}

/**
 * 枚举可用的存储路径。
 *
 * 不依赖单一来源：参考分支只用了原生反射 StorageManager.getVolumeList()，
 * 该方法在 API 22 上存在、在高版本被移除（异常被吞后返回空列表），
 * 结果就是「只有 Android 5.1 会列出 U 盘路径并进入扫描链路」，也是崩溃只出现在 5.1 的原因之一。
 * 这里改为多来源合并 + 逐个可读性校验 + 全量异常兜底：
 *  1. 内置存储根目录
 *  2. 原生反射返回的可移除/不可移除卷（成功就用，失败忽略）
 *  3. /storage、/mnt 下的挂载点（USB OTG 常见位置）
 *  4. 已授权的 SAF 目录（content:// tree URI）
 */
export const discoverStoragePaths = async(): Promise<StoragePath[]> => {
  const result: StoragePath[] = []
  const seen = new Set<string>()

  const add = async(path: string, kind: StoragePathKind, label: string) => {
    if (!path || seen.has(path)) return
    seen.add(path)
    // SAF tree URI 已经拿到持久授权，跳过 stat（部分低版本 provider 的 stat 不可靠）
    if (!path.startsWith('content://')) {
      try {
        const info = await stat(path)
        if (!info || info.canRead === false) return
      } catch {
        return
      }
    }
    result.push({ path, kind, label })
  }

  await add(externalStorageDirectoryPath, 'internal', '内置存储')

  const removable = await safeCall(getExternalStoragePaths(true), [] as string[])
  for (const path of removable) await add(path, 'external', '外置存储')
  const fixed = await safeCall(getExternalStoragePaths(false), [] as string[])
  for (const path of fixed) await add(path, 'external', '存储卷')

  for (const base of ['/storage', '/mnt']) {
    const entries = await safeCall(readDir(base), [] as FileType[])
    for (const entry of entries.slice(0, 100)) {
      if (!entry.isDirectory || !entry.path) continue
      const name = (entry.name ?? '').toLowerCase()
      // 内置模拟存储的别名，跳过避免重复
      if (name === 'emulated' || name === 'self' || name === 'sdcard') continue
      await add(entry.path, 'external', '外置存储')
    }
  }

  const safPaths = await safeCall(getManagedFolders(), [] as string[])
  for (const path of safPaths) await add(path, 'saf', '已授权目录')

  return result
}

/** 校验用户手动输入的路径是否可读（失败返回错误信息而不是抛异常） */
export const validatePath = async(path: string): Promise<string | null> => {
  if (!path) return 'empty'
  const valid = path.startsWith('content://') || (path.startsWith('/') && !/[\\:*?"<>|]/.test(path))
  if (!valid) return 'invalid'
  if (path.startsWith('content://')) return null
  try {
    const info = await stat(path)
    return info?.canRead === false ? 'denied' : null
  } catch {
    return 'denied'
  }
}
