import { NativeModules, Platform } from 'react-native'

const { DrawerScrim } = NativeModules

/**
 * 清除指定 DrawerLayout 的原生黑色 scrim 遮罩，让 transparent 抽屉能干净透出背景图。
 * 仅 Android 生效；老安装包未包含该原生模块时静默忽略。
 */
export const clearDrawerScrim = (reactTag: number) => {
  if (Platform.OS != 'android') return
  try {
    DrawerScrim?.clearScrim?.(reactTag)
  } catch { /* 老安装包无该模块时忽略 */ }
}
