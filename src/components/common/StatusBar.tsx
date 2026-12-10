import { useEffect } from 'react'
import { useTheme } from '@/store/theme/hook'
import { StatusBar as RNStatusBar } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import { setStatusBarCompat, isStatusBarCompatAvailable, type StatusBarCompatMode } from '@/utils/nativeModules/statusBarCompat'

const StatusBar = function() {
  const theme = useTheme()
  const compatMode = useSettingValue('common.statusBarCompat') as StatusBarCompatMode
  const isDark = theme.isDark
  const statusBarStyle = isDark ? 'light-content' : 'dark-content'
  // 兼容逻辑仅 Android 6.0 以下启用；6.0+ 一律走 RN 原始处理
  const compatAvailable = isStatusBarCompatAvailable()
  // 深色底兜底模式：仅低版本生效，状态栏占用独立空间并填深色，白色图标才清晰
  const useDarkBg = compatAvailable && compatMode == 'darkBg'
  const bgColor = useDarkBg ? (isDark ? '#000000' : '#303030') : 'rgba(0,0,0,0)'

  useEffect(() => {
    if (!compatAvailable) return
    // 延后一点，确保 RN 自身的 setColor/setStyle 先执行完，再由原生模块覆盖图标 flag
    const timer = setTimeout(() => {
      setStatusBarCompat(compatMode, isDark)
    }, 100)
    return () => { clearTimeout(timer) }
  }, [compatMode, isDark, compatAvailable])

  return <RNStatusBar backgroundColor={bgColor} barStyle={useDarkBg ? 'light-content' : statusBarStyle} translucent={!useDarkBg} />
}

StatusBar.currentHeight = RNStatusBar.currentHeight ?? 0
StatusBar.setBarStyle = RNStatusBar.setBarStyle

export default StatusBar
