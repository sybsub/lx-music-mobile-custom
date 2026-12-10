import { useSyncExternalStore } from 'react'
import { LayoutAnimation, Platform, UIManager } from 'react-native'
import { NAV_MENUS, type NAV_ID_Type } from '@/config/constant'
import { getData, saveData } from '@/plugins/storage'
import { log } from '@/utils/log'

/** 独立前缀，避免与上游数据冲突，方便后续同步上游 */
export const NAV_MENU_ORDER_KEY = '@nav_menu_order_v1'

const navMenuMap: Partial<Record<NAV_ID_Type, typeof NAV_MENUS[number]>> = {}
for (const menu of NAV_MENUS) navMenuMap[menu.id] = menu
export const NAV_MENU_MAP = navMenuMap as Record<NAV_ID_Type, typeof NAV_MENUS[number]>

const DEFAULT_ORDER: NAV_ID_Type[] = NAV_MENUS.map(menu => menu.id)
const knownIds = new Set<string>(DEFAULT_ORDER)

// Android 上部分 RN 版本需要显式开启布局动画；新版本默认已开启，做兼容调用
if (Platform.OS == 'android') {
  try {
    ;(UIManager as any).setLayoutAnimationEnabledExperimental?.(true)
  } catch { /* 忽略：新版本 RN 无此方法也正常 */ }
}

/** 拖动换位时的布局过渡，避免菜单项瞬间跳变显得僵硬 */
const DRAG_LAYOUT_ANIMATION: Parameters<typeof LayoutAnimation.configureNext>[0] = {
  duration: 150,
  create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
  update: { type: LayoutAnimation.Types.easeInEaseOut },
  delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
}

/**
 * 两份顺序：
 * - order：实时顺序。拖动过程中每次换位都更新，只驱动侧栏重绘（拖拽动画效果）。
 * - committedOrder：已提交顺序。只在松手/重置时更新，驱动竖屏 PagerView 重建。
 * 分开是为了避免拖动过程中每换位一次就把整个 PagerView 重建一次（会卡顿甚至打断手势）。
 */
let order: NAV_ID_Type[] = [...DEFAULT_ORDER]
let committedOrder: NAV_ID_Type[] = [...DEFAULT_ORDER]
let initialized = false

const liveListeners = new Set<() => void>()
const committedListeners = new Set<() => void>()
const emitLive = () => { for (const listener of liveListeners) listener() }
const emitCommitted = () => { for (const listener of committedListeners) listener() }

const subscribeLive = (listener: () => void) => {
  liveListeners.add(listener)
  return () => { liveListeners.delete(listener) }
}
const subscribeCommitted = (listener: () => void) => {
  committedListeners.add(listener)
  return () => { committedListeners.delete(listener) }
}
const getServerSnapshot = () => DEFAULT_ORDER

/** 侧栏用：实时顺序（拖动中即时反馈） */
export const useNavMenuOrder = (): NAV_ID_Type[] => useSyncExternalStore(subscribeLive, () => order, getServerSnapshot)
/** 竖屏分页用：已提交顺序（只在松手后变化） */
export const useCommittedNavMenuOrder = (): NAV_ID_Type[] => useSyncExternalStore(subscribeCommitted, () => committedOrder, getServerSnapshot)
export const getNavMenuOrder = () => order

/** 排序后的第一个菜单，应用启动时进入该页面 */
export const getFirstNavId = (): NAV_ID_Type => committedOrder[0] ?? DEFAULT_ORDER[0]

const sameOrder = (a: NAV_ID_Type[], b: NAV_ID_Type[]) =>
  a.length == b.length && a.every((id, index) => id == b[index])

/** 提交顺序：更新分页映射并落盘；顺序没变化时不触发重建 */
const commit = () => {
  if (sameOrder(committedOrder, order)) return
  committedOrder = [...order]
  emitCommitted()
  void saveData(NAV_MENU_ORDER_KEY, committedOrder).catch((err: any) => {
    log.warn('[navMenuOrder] save failed: ' + (err?.message ?? String(err)))
  })
}

/** 启动时载入自定义顺序，并兼容上游新增/移除菜单项 */
export const initNavMenuOrder = async() => {
  if (initialized) return
  initialized = true
  try {
    const saved = await getData<NAV_ID_Type[]>(NAV_MENU_ORDER_KEY)
    if (Array.isArray(saved)) {
      const valid = saved.filter(id => typeof id == 'string' && knownIds.has(id))
      const unique = Array.from(new Set(valid))
      // 上游同步后新增的菜单自动补到末尾，避免缺失
      order = [...unique, ...DEFAULT_ORDER.filter(id => !unique.includes(id))]
    }
  } catch (err: any) {
    log.warn('[navMenuOrder] load failed: ' + (err?.message ?? String(err)))
  }
  committedOrder = [...order]
  emitLive()
  emitCommitted()
}

/**
 * 把 from 位置的菜单移动到 to 位置。
 * 拖动过程中 shouldPersist=false（只改实时顺序），松手后统一提交一次。
 */
export const moveNavMenu = (from: number, to: number, shouldPersist = true) => {
  if (from == to || from < 0 || to < 0 || from >= order.length || to >= order.length) return
  const next = [...order]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  // 必须在触发重渲染之前配置，下一次布局提交才会带过渡
  LayoutAnimation.configureNext(DRAG_LAYOUT_ANIMATION)
  order = next
  emitLive()
  if (shouldPersist) commit()
}

export const persistNavMenuOrder = () => { commit() }

export const resetNavMenuOrder = () => {
  order = [...DEFAULT_ORDER]
  emitLive()
  commit()
}
