import { memo } from 'react'
import { Platform, View } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import ImageBackground from '@/components/common/ImageBackground'
import { useWindowSize } from '@/utils/hooks'
import { scaleSizeAbsHR } from '@/utils/pixelRatio'
import { defaultHeaders } from './common/Image'
import SizeView from './SizeView'
import { useBgPic } from '@/store/common/hook'
import { solidBackground } from '@/core/customTheme'

interface Props {
  children: React.ReactNode
}

const BLUR_RADIUS = Math.max(scaleSizeAbsHR(18), 10)
/** GKUI 这类 Android 5.x 车机做全屏模糊是软件渲染，代价极高，直接关掉 */
const LOW_API = Platform.OS == 'android' && Number(Platform.Version) <= 22
const EFFECTIVE_BLUR_RADIUS = LOW_API ? 0 : BLUR_RADIUS

/**
 * 背景层单独抽成 memo 组件。
 * 原实现把 children 放进 useMemo 的依赖里，而 children 每次父渲染都是新的
 * element 对象，导致 useMemo 永远失效、全屏 ImageBackground 被反复卸载重建：
 * 手机上性能足够看不出来，低配车机上会造成持续的图片重新解码、内存抖动，
 * 大图时尤其容易 OOM 崩溃。
 * 拆开后背景只在主题/封面/窗口尺寸变化时更新，页面内容刷新不再动它。
 */
export const BgLayer = memo(({ theme, pic, width, height, solid }: {
  theme: ReturnType<typeof useTheme>
  pic: string | null
  width: number
  height: number
  solid: boolean
}) => {
  const style = { position: 'absolute' as const, left: 0, top: 0, height, width, backgroundColor: theme['c-content-background'] }
  // resizeMethod="resize" 让 Android 按 view 尺寸降采样，避免 1MB 高分辨率图
  // 解码成几十 MB 位图；fadeDuration=0 去掉每帧淡入动画。
  if (pic) {
    return (
      <ImageBackground
        style={style}
        source={{ uri: pic, headers: defaultHeaders }}
        resizeMode="cover"
        resizeMethod="resize"
        fadeDuration={0}
        blurRadius={EFFECTIVE_BLUR_RADIUS}>
        <View style={{ flex: 1, flexDirection: 'column', backgroundColor: theme['c-content-background'], opacity: 0.76 }} />
      </ImageBackground>
    )
  }
  return (
    <ImageBackground
      style={style}
      source={solid ? undefined : theme['bg-image']}
      resizeMode="cover"
      resizeMethod="resize"
      fadeDuration={0} />
  )
})

export default ({ children }: Props) => {
  const theme = useTheme()
  const windowSize = useWindowSize()
  const bgPic = useBgPic()
  // 兜底开关开启时连动态封面也一起停掉，彻底不解码任何全屏图片
  const solid = solidBackground()
  const pic = solid ? null : bgPic

  return (
    <>
      <SizeView />
      <View style={{ flex: 1, overflow: 'hidden' }}>
        <BgLayer theme={theme} pic={pic} width={windowSize.width} height={windowSize.height} solid={solid} />
        <View style={{ flex: 1, flexDirection: 'column', backgroundColor: pic ? undefined : theme['c-main-background'] }}>
          {children}
        </View>
      </View>
    </>
  )
}
