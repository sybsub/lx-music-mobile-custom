import { Dimensions, NativeModules, PixelRatio, Platform } from 'react-native'
import { copyFile, temporaryDirectoryPath, unlink } from '@/utils/fs'

export interface ThemeImageResult {
  /** 已降采样到屏幕尺寸的 JPEG 文件名（私有目录内，不含路径） */
  bg: string
  /** 96px 正方形缩略图文件名 */
  thumb: string
}

interface ThemeImageNativeModule {
  resizeThemeImage?: (
    src: string,
    dir: string,
    maxWidth: number,
    maxHeight: number,
  ) => Promise<ThemeImageResult>
}

const themeImageModule = NativeModules.ThemeImageModule as ThemeImageNativeModule | undefined

/** 老包不含该模块时自动降级（不允许回退到读原图 base64，避免车机 OOM） */
export const hasThemeImageModule = (): boolean =>
  Platform.OS == 'android' && typeof themeImageModule?.resizeThemeImage == 'function'

/** 当前窗口的像素尺寸，横竖屏切换后按最新值重新计算 */
export const getScreenPixelSize = (): { width: number, height: number } => {
  const { width, height } = Dimensions.get('window')
  const ratio = PixelRatio.get()
  return {
    width: Math.max(320, Math.round(width * ratio)),
    height: Math.max(320, Math.round(height * ratio)),
  }
}

/**
 * 把用户选中的原图交给原生层降采样，返回私有目录内的背景图与缩略图文件名。
 * 原图全程不进 JS 内存、也不落盘保留；调用方只保存这两个文件名。
 */
const callNative = async(src: string, dir: string): Promise<ThemeImageResult> => {
  const { width, height } = getScreenPixelSize()
  const result = await themeImageModule!.resizeThemeImage!(src, dir, width, height)
  if (!result?.bg || !result?.thumb) throw new Error('IMAGE_PROCESS_FAILED')
  return result
}

export const prepareThemeImage = async(src: string, dir: string): Promise<ThemeImageResult> => {
  if (!hasThemeImageModule()) throw new Error('NO_IMAGE_MODULE')
  try {
    return await callNative(src, dir)
  } catch (err) {
    if ((err as { code?: string })?.code != 'IMAGE_OPEN_FAILED') throw err
    // 部分车机 ROM 对文件选择器返回的 URI 解析方式不同：改用项目里已验证可用的
    // 原生复制把图片先落到缓存文件，再用本地路径重试（全程不进 JS 内存）。
    const tmp = `${temporaryDirectoryPath}/theme_src_${Date.now()}.img`
    try {
      await copyFile(src, tmp)
      return await callNative(tmp, dir)
    } finally {
      await unlink(tmp).catch(() => {})
    }
  }
}
