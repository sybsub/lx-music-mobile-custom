import { NativeModules, Platform } from 'react-native'

const { StatusBarCompat } = NativeModules

export type StatusBarCompatMode = 'auto' | 'darkIcons' | 'darkIcons2' | 'darkBg'

/**
 * 是否启用状态栏兼容逻辑。
 * 仅在 Android 6.0（API 23）以下启用；6.0+ 及非 Android 平台一律走 RN 原始处理方式。
 */
export const isStatusBarCompatAvailable = (): boolean => {
  if (Platform.OS != 'android') return false
  const version = typeof Platform.Version === 'number' ? Platform.Version : Number(Platform.Version)
  return version < 23
}

/**
 * 调用原生状态栏兼容逻辑（仅写入图标深色 flag，不触碰状态栏背景色）。
 * - auto：清掉本模块加过的深色图标 flag，交回 RN 自身逻辑
 * - darkIcons：深色图标1，0x08 legacy flag（GKUI 等高德车机 ROM 识别）
 * - darkIcons2：深色图标2，标准 SYSTEM_UI_FLAG_LIGHT_STATUS_BAR (0x2000)
 * - darkBg：图标保持浅色，深色状态栏底色由 RN 的 StatusBar 组件设置
 * isDark 为当前是否暗色主题。
 */
export const setStatusBarCompat = (mode: StatusBarCompatMode, isDark: boolean) => {
  if (!isStatusBarCompatAvailable()) return
  try {
    StatusBarCompat?.setCompat?.(mode, isDark)
  } catch { /* 老安装包未包含该原生模块时忽略 */ }
}
