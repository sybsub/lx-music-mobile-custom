import { useCallback, useEffect, useRef, useState } from 'react'
import { TouchableOpacity, View } from 'react-native'

import MusicList from './MusicList'
import MyList, { type MyListType } from './MyList'
import Text from '@/components/common/Text'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useBackHandler } from '@/utils/hooks/useBackHandler'
import commonState from '@/store/common/state'

/**
 * 「我的列表」改成两级页面：
 *  - 一级：所有列表（进入页面时默认展示）
 *  - 二级：某个列表里的歌曲
 * 点列表名进入二级；按返回键或点子标题栏回到一级；在一级按返回键才退回桌面。
 *
 * 原来这里是 DrawerLayoutAndroid：进入页面直接显示「试听列表」的歌曲，
 * 想换列表必须先把抽屉拉出来，返回键也没有 JS 处理，会直接退出应用。
 */
export default () => {
  const theme = useTheme()
  const t = useI18n()
  const myListRef = useRef<MyListType>(null)
  const [showAllLists, setShowAllLists] = useState(true)

  useEffect(() => {
    const handleNavIdUpdate = (id: typeof commonState.navActiveId) => {
      // 每次进入「我的列表」都从所有列表开始
      if (id == 'nav_love') setShowAllLists(true)
    }
    // 复用已有事件：子标题栏点击 -> true（回一级），列表项点击 -> false（进二级）
    const changeVisible = (visible: boolean) => { setShowAllLists(visible) }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)
    global.app_event.on('changeLoveListVisible', changeVisible)
    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
      global.app_event.off('changeLoveListVisible', changeVisible)
    }
  }, [])

  useBackHandler(useCallback(() => {
    // 不是当前页面时不要抢返回键，交给其它页面 / 系统
    if (commonState.navActiveId != 'nav_love') return false
    if (showAllLists) return false // 一级页面：交回系统，返回桌面
    setShowAllLists(true) // 二级页面：返回所有列表
    return true
  }, [showAllLists]))

  return (
    // 两级页面互斥渲染：不能让歌曲页常驻挂载，因为它内部的标题栏带 zIndex:2，
    // 会浮在一级页上方造成「试听列表 / 搜索框 / 所有列表」文字与背景重叠。
    // 同时容器保持透明，让 PageContent 的主题背景（c-main-background / 背景图）透出来；
    // c-content-background 在多数主题里是写死的纯白，不能用它铺底。
    <View style={styles.container}>
      {showAllLists
        ? <View style={styles.allLists}>
            <View style={{ ...styles.header, borderBottomColor: theme['c-border-background'] }}>
              <Text size={17}>{t('list_all_lists')}</Text>
              <TouchableOpacity
                style={{ ...styles.createBtn, backgroundColor: theme['c-button-background'] }}
                onPress={() => { myListRef.current?.createList() }}>
                <Text size={12} color={theme['c-button-font']}>{t('list_create')}</Text>
              </TouchableOpacity>
            </View>
            <MyList ref={myListRef} />
          </View>
        : <MusicList />}
    </View>
  )
}

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'column',
  },
  allLists: {
    flex: 1,
    flexDirection: 'column',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 46,
    paddingLeft: 15,
    paddingRight: 12,
    borderBottomWidth: 1,
    flexGrow: 0,
    flexShrink: 0,
  },
  createBtn: {
    paddingLeft: 12,
    paddingRight: 12,
    paddingTop: 6,
    paddingBottom: 6,
    borderRadius: 4,
  },
})
