import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'

import { type Source } from '@/store/songlist/state'
import List, { type ListProps, type ListType } from './List'
import { useTheme } from '@/store/theme/hook'
import { useBgPic } from '@/store/common/hook'
import { useWindowSize } from '@/utils/hooks'
import { createStyle } from '@/utils/tools'
import { solidBackground } from '@/core/customTheme'
import { BgLayer } from '@/components/PageContent'


export default () => {
  const [visible, setVisible] = useState(false)
  const listRef = useRef<ListType>(null)
  const theme = useTheme()
  const windowSize = useWindowSize()
  const bgPic = useBgPic()
  const solid = solidBackground()
  const pic = solid ? null : bgPic
  // const [info, setInfo] = useState({ souce: 'kw', activeId: '' })


  useEffect(() => {
    let isInited = false
    const handleShow = (source: Source, id: string) => {
      if (isInited) {
        listRef.current?.loadTag(source, id)
      } else {
        requestAnimationFrame(() => {
          setVisible(true)
          requestAnimationFrame(() => {
            listRef.current?.loadTag(source, id)
          })
        })
        isInited = true
      }
    }
    global.app_event.on('showSonglistTagList', handleShow)

    return () => {
      global.app_event.off('showSonglistTagList', handleShow)
    }
  }, [])

  const handleTagChange: ListProps['onTagChange'] = (name, id) => {
    global.app_event.hideSonglistTagList()
    requestAnimationFrame(() => {
      global.app_event.songlistTagInfoChange(name, id)
    })
  }

  return (
    visible
      ? (
        <View style={styles.container}>
          {/* 与 Home 主侧栏一致：抽屉内铺全屏尺寸的主题背景图，超出抽屉宽度的部分裁掉，
              显示背景图左侧部分，与主页面背景连续 */}
          <View style={styles.bgLayer} pointerEvents="none">
            <BgLayer theme={theme} pic={pic} width={windowSize.width} height={windowSize.height} solid={solid} />
          </View>
          {/* 内容层盖一层 c-main-background 主题遮罩（其 alpha 即「遮罩浓度」），
              使抽屉透明度与主页面一致；动态封面图时 BgLayer 内部已带 0.76 遮罩 */}
          <View style={{ flex: 1, backgroundColor: pic ? undefined : theme['c-main-background'] }}>
            <List ref={listRef} onTagChange={handleTagChange} />
          </View>
        </View>
      )
      : null
  )
}

const styles = createStyle({
  container: {
    flex: 1,
    overflow: 'hidden',
  },
  bgLayer: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
})
