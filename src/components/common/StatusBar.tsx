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

    // 重放 RN 侧的状态栏底色/透明/图标样式，再覆盖原生深色图标 flag。
    // 触发时机不止「回到前台」：push 新页面（如歌单歌曲列表）时，本组件是随新页面
    // 才挂载的，RNN 会在转场结束后再次写状态栏，把透明底冲成纯黑、深色图标位被清掉，
    // 表现为状态栏纯黑且看不到任何文本图标。挂载时同样要延后重放。
    // 低版本车机较慢，分两次应用（200ms / 600ms），保证最终状态正确。
    const applyStatus = () => {
      RNStatusBar.setBackgroundColor(bgColor, false)
      RNStatusBar.setTranslucent(translucent)
      RNStatusBar.setBarStyle(barStyle, false)
      if (compatAvailable) setStatusBarCompat(compatMode, isDark)
    }
    timers.push(setTimeout(applyStatus, 200))
    timers.push(setTimeout(applyStatus, 600))

    return () => {
      timers.forEach(clearTimeout)
    }
  }, [compatMode, isDark, compatAvailable, bgColor, translucent, barStyle, resumeCount])

  return <RNStatusBar backgroundColor={bgColor} barStyle={barStyle} translucent={translucent} />
}

StatusBar.currentHeight = RNStatusBar.currentHeight ?? 0
StatusBar.setBarStyle = RNStatusBar.setBarStyle

export default StatusBar
