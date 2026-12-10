import { memo } from 'react'
import { ScrollView, TouchableOpacity, View, type LayoutChangeEvent } from 'react-native'
import { useI18n } from '@/lang'
import { useBgPic, useNavActiveId, useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { Icon } from '@/components/common/Icon'
import { confirmDialog, createStyle, exitApp as backHome } from '@/utils/tools'
import type { NAV_ID_Type } from '@/config/constant'
import { NAV_MENU_MAP, useNavMenuOrder } from '@/core/navMenuOrder'
import { useNavMenuDrag, type NavMenuDragHandlers } from '@/utils/hooks/useNavMenuDrag'
import { exitApp, setNavActiveId } from '@/core/common'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { BorderWidths } from '@/theme'
import { useWindowSize } from '@/utils/hooks'
import { solidBackground } from '@/core/customTheme'
import { BgLayer } from '@/components/PageContent'

const styles = createStyle({
  container: {
    flex: 1,
    // 抽屉内铺全屏尺寸的背景图，超出抽屉宽度的部分要裁掉，避免盖住右侧内容
    overflow: 'hidden',
  },
  // 背景层绝对定位在抽屉最底部，尺寸取全屏宽高、左上角对齐，
  // 使抽屉显示的是背景图左侧部分，与主页面背景完全连续（同横屏 Aside）
  bgLayer: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  header: {
    paddingTop: 40,
    paddingBottom: 50,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerText: {
    textAlign: 'center',
    marginLeft: 16,
  },
  menus: {
    flex: 1,
  },
  scrollContent: {
    // 内容不足时撑满可滚动区；超出时可正常下滑
    flexGrow: 1,
  },
  list: {
    paddingTop: 10,
    paddingBottom: 10,
    flexGrow: 1,
  },
  extras: {
    flexGrow: 0,
    flexShrink: 0,
    borderTopWidth: BorderWidths.normal,
  },
  menuItem: {
    flexDirection: 'row',
    paddingTop: 13,
    paddingBottom: 13,
    paddingLeft: 25,
    paddingRight: 25,
    alignItems: 'center',
  },
  menuItemDragging: {
    borderRadius: 4,
    elevation: 6,
    transform: [{ scale: 1.04 }],
  },
  iconContent: {
    width: 24,
    alignItems: 'center',
  },
  text: {
    paddingLeft: 20,
    flexShrink: 1,
    flexGrow: 1,
  },
})

const Header = () => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  return (
    <View style={{ paddingTop: statusBarHeight, backgroundColor: theme['c-primary-light-700-alpha-500'] }}>
      <View style={styles.header}>
        <Icon name="logo" color={theme['c-primary-dark-100-alpha-300']} size={28} />
        <Text style={styles.headerText} size={28} color={theme['c-primary-dark-100-alpha-300']}>LX Music</Text>
      </View>
    </View>
  )
}

/** 可排序的菜单项：纯展示，点击/长按/拖拽统一由父级 PanResponder 处理 */
const MenuItem = ({ id, icon, dragging, pressing, panHandlers, onLayout }: {
  id: NAV_ID_Type
  icon: string
  dragging: boolean
  pressing: boolean
  panHandlers: NavMenuDragHandlers
  onLayout?: (evt: LayoutChangeEvent) => void
}) => {
  const t = useI18n()
  const activeId = useNavActiveId()
  const theme = useTheme()
  const active = activeId == id

  return (
    <View
      {...panHandlers}
      onLayout={onLayout}
      style={[
        styles.menuItem,
        dragging
          ? { ...styles.menuItemDragging, backgroundColor: theme['c-primary-background-hover'] }
          : pressing ? { backgroundColor: theme['c-primary-background-hover'] } : null,
      ]}>
      <View style={styles.iconContent}>
        <Icon name={icon} size={20} color={active ? theme['c-primary-font-active'] : theme['c-font-label']} />
      </View>
      <Text style={styles.text} color={active ? theme['c-primary-font'] : undefined}>{t(id)}</Text>
      {dragging ? <Icon name="menu" size={14} color={theme['c-font-label']} /> : null}
    </View>
  )
}

/** 底部附加按钮（返回桌面 / 退出应用）不参与排序 */
type ExtraId = 'nav_exit' | 'back_home'
const ExtraMenuItem = ({ id, icon, onPress }: {
  id: ExtraId
  icon: string
  onPress: (id: ExtraId) => void
}) => {
  const t = useI18n()
  const theme = useTheme()
  return (
    <TouchableOpacity style={styles.menuItem} onPress={() => { onPress(id) }}>
      <View style={styles.iconContent}>
        <Icon name={icon} size={20} color={theme['c-font-label']} />
      </View>
      <Text style={styles.text}>{t(id)}</Text>
    </TouchableOpacity>
  )
}

export default memo(() => {
  const theme = useTheme()
  const showBackBtn = useSettingValue('common.showBackBtn')
  const showExitBtn = useSettingValue('common.showExitBtn')
  const order = useNavMenuOrder()
  const windowSize = useWindowSize()
  const bgPic = useBgPic()
  const solid = solidBackground()
  const pic = solid ? null : bgPic

  const handleExtraPress = (id: ExtraId) => {
    if (id == 'nav_exit') {
      void confirmDialog({
        message: global.i18n.t('exit_app_tip'),
        confirmButtonText: global.i18n.t('list_remove_tip_button'),
      }).then(isExit => {
        if (!isExit) return
        exitApp('Exit Btn')
      })
      return
    }
    backHome()
  }

  const handleMenuPress = (id: NAV_ID_Type) => {
    global.app_event.changeMenuVisible(false)
    setNavActiveId(id)
  }
  const { draggingId, pressingId, getHandlers, onItemLayout, listTouchHandlers } = useNavMenuDrag(handleMenuPress)

  return (
    <View style={styles.container}>
      {/* 与 PageContent 完全一致的背景层：抽屉区域显示干净的背景图，
          不再透出下面密密麻麻的歌单封面，与横屏侧栏观感一致。 */}
      <View style={styles.bgLayer} pointerEvents="none">
        <BgLayer theme={theme} pic={pic} width={windowSize.width} height={windowSize.height} solid={solid} />
      </View>
      {/* 与 PageContent 一致的内容层：静态主题图时用 c-main-background 盖一层
          主题遮罩（其 alpha 正是主题设置里的「遮罩浓度」），这样抽屉的透明度
          与主页面完全相同。动态封面图时 BgLayer 内部已带 0.76 遮罩，这里透明。 */}
      <View style={{ flex: 1, backgroundColor: pic ? undefined : theme['c-main-background'] }}>
        <Header />
        {/* 只有菜单列表可滚动；返回桌面/退出应用固定在抽屉底部 */}
        <ScrollView
          style={styles.menus}
          contentContainerStyle={styles.scrollContent}
          scrollEnabled={!draggingId}
          showsVerticalScrollIndicator>
          <View style={styles.list} {...listTouchHandlers}>
            {order.map(id => (
              <MenuItem
                key={id}
                id={id}
                icon={NAV_MENU_MAP[id].icon}
                dragging={draggingId == id}
                pressing={pressingId == id}
                panHandlers={getHandlers(id)}
                onLayout={onItemLayout} />
            ))}
          </View>
        </ScrollView>
        <View style={{ ...styles.extras, borderTopColor: theme['c-border-background'] }}>
          {showBackBtn ? <ExtraMenuItem id="back_home" icon="home" onPress={handleExtraPress} /> : null}
          {showExitBtn ? <ExtraMenuItem id="nav_exit" icon="exit2" onPress={handleExtraPress} /> : null}
        </View>
      </View>
    </View>
  )
})
