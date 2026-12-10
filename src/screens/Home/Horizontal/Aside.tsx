import { memo, useMemo } from 'react'
import { ScrollView, TouchableOpacity, View, type LayoutChangeEvent } from 'react-native'
import { useFontSize, useNavActiveId, useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import useWindowSize from '@/utils/hooks/useWindowSize'
import { useNavMenuDrag, type NavMenuDragHandlers } from '@/utils/hooks/useNavMenuDrag'
import { useI18n } from '@/lang'
import { confirmDialog, createStyle, exitApp as backHome } from '@/utils/tools'
import type { NAV_ID_Type } from '@/config/constant'
import { NAV_MENU_MAP, useNavMenuOrder } from '@/core/navMenuOrder'
import { exitApp, setNavActiveId } from '@/core/common'
import { BorderWidths } from '@/theme'
import { useSettingValue } from '@/store/setting/hook'
import { scaleSizeW, setSpText } from '@/utils/pixelRatio'

const NAV_TEXT_SIZE = 13
const NAV_WIDTH_MIN = 108
/**
 * 字号放到很大时，菜单文字需要的宽度会明显超过 200，
 * 放宽上限避免文字被截成「显示不全」。正常字号下 needed 远小于旧上限，
 * 所以侧栏宽度与之前完全一致，只有把字号调大后才会变宽。
 */
const NAV_WIDTH_MAX = 240

/** 估算文本渲染宽度：CJK 全角字符按 1 个字宽，拉丁/数字按 0.58 个字宽 */
const estimateTextWidth = (text: string, fontSize: number): number => {
  let width = 0
  for (const ch of text) {
    width += /[\u1100-\u11FF\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6\u3000-\u303F]/.test(ch)
      ? fontSize
      : fontSize * 0.58
  }
  return width
}

/**
 * 横屏侧栏宽度 = 当前语言下「最长菜单文字」实际需要的宽度 + 图标 + 内边距。
 * 语言、字号、底部附加按钮显隐变化都会重新计算；再用屏宽做上限保护。
 */
export const getHorizontalNavWidth = (labels: string[], fontSize: number, windowWidth: number) => {
  const maxTextWidth = labels.reduce((max, label) => Math.max(max, estimateTextWidth(label, fontSize)), 0)
  const fixedWidth = Math.max(
    scaleSizeW(16) + scaleSizeW(24) + scaleSizeW(14) + scaleSizeW(6) + scaleSizeW(4),
    90,
  )
  const needed = Math.ceil(fixedWidth + maxTextWidth)
  // 大字号下允许侧栏多占一点宽度，但始终不超过屏宽的 45%，避免挤死右侧内容
  const screenLimit = windowWidth > 0 ? Math.floor(windowWidth * 0.45) : NAV_WIDTH_MAX
  return Math.round(Math.min(NAV_WIDTH_MAX, screenLimit, Math.max(NAV_WIDTH_MIN, needed)))
}

const styles = createStyle({
  container: {
    flexGrow: 0,
    flexShrink: 0,
    borderRightWidth: BorderWidths.normal,
    paddingBottom: 10,
  },
  header: {
    paddingTop: 15,
    paddingBottom: 15,
    paddingLeft: 16,
    flexDirection: 'row',
    justifyContent: 'flex-start',
    alignItems: 'center',
  },
  headerText: {
    textAlign: 'center',
    marginLeft: 10,
  },
  menus: {
    flex: 1,
  },
  scrollContent: {
    // 内容不足时撑满可滚动区；超出时可正常下滑
    flexGrow: 1,
  },
  list: {
    paddingBottom: 15,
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
    paddingLeft: 16,
    paddingRight: 6,
    justifyContent: 'flex-start',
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
    paddingLeft: 14,
    flexShrink: 1,
    flexGrow: 1,
  },
})

const Header = () => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  return (
    <View style={{ paddingTop: statusBarHeight }}>
      <View style={styles.header}>
        <Icon name="logo" color={theme['c-primary-dark-100-alpha-300']} size={22} />
        <Text style={styles.headerText} size={13} color={theme['c-primary-dark-100-alpha-300']} numberOfLines={1}>LX Music</Text>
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
      <Text style={styles.text} size={13} color={active ? theme['c-primary-font'] : undefined} numberOfLines={1}>{t(id)}</Text>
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
      <Text style={styles.text} size={13} numberOfLines={1}>{t(id)}</Text>
    </TouchableOpacity>
  )
}

export default memo(() => {
  const theme = useTheme()
  const t = useI18n()
  const windowSize = useWindowSize()
  useFontSize() // 订阅字号变化，触发侧栏宽度重新计算
  const showBackBtn = useSettingValue('common.showBackBtn')
  const showExitBtn = useSettingValue('common.showExitBtn')
  const order = useNavMenuOrder()

  const labels = useMemo(() => {
    const list = order.map(id => t(id))
    if (showBackBtn) list.push(t('back_home'))
    if (showExitBtn) list.push(t('nav_exit'))
    list.push('LX Music')
    return list
  }, [t, order, showBackBtn, showExitBtn])

  const navWidth = getHorizontalNavWidth(labels, setSpText(NAV_TEXT_SIZE), windowSize.width)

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
    <View style={{ ...styles.container, width: navWidth, borderRightColor: theme['c-border-background'] }}>
      <Header />
      {/* 只有菜单列表可滚动；返回桌面/退出应用固定在侧栏底部，不跟着上下滑。
          菜单项不再抢 responder，ScrollView 始终能接收下滑手势。 */}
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
  )
})
