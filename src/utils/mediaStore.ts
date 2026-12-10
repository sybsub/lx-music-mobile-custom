import { NativeModules, Platform } from 'react-native'

interface MediaStoreNativeModule {
  getAudioContentUri?: (path: string) => Promise<string | null>
}

const mediaStoreModule = NativeModules.MediaStoreModule as MediaStoreNativeModule | undefined

/** 原生 MediaStore 模块是否可用（老包未包含该模块时自动降级） */
export const hasMediaStoreUri = () =>
  Platform.OS == 'android' && typeof mediaStoreModule?.getAudioContentUri == 'function'

/**
 * 把本地音频的绝对路径换成 MediaStore 的 content://media/external/audio/media/<id>。
 *
 * 参考 APlayer（同为 media3 1.8.0）在 Android 5.1 车机上播 U 盘歌曲的做法：
 * 由系统 MediaProvider 打开文件描述符，App 进程不按路径 open U 盘。
 * 查不到索引时原生层会扫描一次；仍拿不到就返回 null，由上层走缓存兜底 / 联网。
 */
export const getMediaStoreAudioUri = async(path: string): Promise<string | null> => {
  if (!hasMediaStoreUri() || !path.startsWith('/')) return null
  try {
    const uri = await mediaStoreModule!.getAudioContentUri!(path)
    return typeof uri == 'string' && uri.startsWith('content://') ? uri : null
  } catch {
    return null
  }
}
