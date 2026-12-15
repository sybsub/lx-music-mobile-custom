import { useEffect, useState } from 'react'
import { useTheme } from '@/store/theme/hook'
import { AppState, StatusBar as RNStatusBar } from 'react-native'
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
  const translucent = !useDarkBg
  const barStyle = useDarkBg ? 'light-content' : statusBarStyle

  // 应用从后台回到前台（或冷启动）时，Android / RNN 会重置状态栏底色与 system ui flag，
  // 导致「深色图标」模式下状态栏变纯黑。这里用计数触发重新应用，覆盖系统重置。
  const [resumeCount, setResumeCount] = useState(0)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') setResumeCount(count => count + 1)
    })
    return () => subscription.remove()
  }, [])

  useEffect(() => {
    const timers: Array<ReturnType<typeof setTimeout>> = []

    if (compatAvailable) {
      // 首次挂载或设置变更：延后执行，确保 RN 自身的 setColor/setStyle 先执行完，
      // 再由原生模块覆盖图标 flag
      timers.push(setTimeout(() => {
        setStatusBarCompat(compatMode, isDark)
      }, 150))
    }

    if (resumeCount > 0) {
      // 回到前台：恢复 RN 侧的状态栏底色/透明/图标样式，再覆盖原生深色图标 flag。
      // 低版本车机较慢，RNN / 系统可能在 resume 之后再改一次状态栏，
      // 因此分两次应用（200ms / 600ms），保证最终状态正确。
      const applyOnResume = () => {
        RNStatusBar.setBackgroundColor(bgColor, false)
        RNStatusBar.setTranslucent(translucent)
        RNStatusBar.setBarStyle(barStyle, false)
        if (compatAvailable) setStatusBarCompat(compatMode, isDark)
      }
      timers.push(setTimeout(applyOnResume, 200))
      timers.push(setTimeout(applyOnResume, 600))
    }

    return () => {
      timers.forEach(clearTimeout)
    }
  }, [compatMode, isDark, compatAvailable, bgColor, translucent, barStyle, resumeCount])

  return <RNStatusBar backgroundColor={bgColor} barStyle={barStyle} translucent={translucent} />
}

StatusBar.currentHeight = RNStatusBar.currentHeight ?? 0
StatusBar.setBarStyle = RNStatusBar.setBarStyle

export default StatusBar
