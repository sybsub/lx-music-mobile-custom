import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type GestureResponderEvent, type LayoutChangeEvent } from 'react-native'
import type { NAV_ID_Type } from '@/config/constant'
import { getNavMenuOrder, moveNavMenu, persistNavMenuOrder } from '@/core/navMenuOrder'

/** 长按 1 秒后才允许拖动排序（原来 320ms，想下滑时极易误触发） */
const LONG_PRESS_MS = 1000
/** 长按生效前移动超过这个距离就判定为滚动，取消本次长按 */
const MOVE_THRESHOLD = 10
/** 完全没有触摸事件超过 15 秒才强制收尾，仅用于极端情况防高亮残留 */
const MAX_GESTURE_MS = 15000
const WATCHDOG_INTERVAL = 2000

export interface NavMenuDragHandlers {
  onTouchStart: (e: GestureResponderEvent) => void
}

/**
 * 侧栏菜单「长按 1s 后上下拖动排序」。
 *
 * 与旧实现的关键区别：**不再用 PanResponder 抢 responder**。
 * 旧版每个菜单项 `onStartShouldSetPanResponder: true` 会在按下瞬间占住
 * responder，字号很大、菜单超出屏幕时 ScrollView 抢不到手势 → 侧栏滚不动；
 * 而 320ms 的长按又很容易在滑动过程中就进入拖拽态，表现为「想下滑却变成排序」。
 *
 * 现在改用容器级的原生冒泡触摸事件（RN 的 BaseViewConfig.android.js 把
 * topTouchStart/Move/End/Cancel 都注册为 bubbling，View 会透传）：
 *  - 菜单项只在 onTouchStart 上报自己的 id 和起点坐标，不占 responder，
 *    ScrollView 从始至终是唯一的手势接收方，内容超出时可正常下滑；
 *  - 容器（不参与重排）稳定接收 move/end，不会因为列表换位丢事件；
 *  - 长按生效前只要明显移动，就取消长按并把这次手势完全让给滚动；
 *  - 静止满 1s 才进入拖拽，此时外层 scrollEnabled 关闭，后续移动用于换位；
 *  - 所有结束路径都无条件清高亮，不再按「静止时长」猜手指是否离开。
 */
export const useNavMenuDrag = (onPress: (id: NAV_ID_Type) => void) => {
  const [draggingId, setDraggingId] = useState<NAV_ID_Type | null>(null)
  const [pressingId, setPressingId] = useState<NAV_ID_Type | null>(null)
  const activeRef = useRef(false)
  const draggingRef = useRef(false)
  const gestureIdRef = useRef<NAV_ID_Type | null>(null)
  const startYRef = useRef(0)
  const startIndexRef = useRef(0)
  const startAtRef = useRef(0)
  const movedRef = useRef(false)
  const cancelledRef = useRef(false)
  const longPressedRef = useRef(false)
  const itemHeightRef = useRef(48)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const watchdogRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const lastTouchAtRef = useRef(0)
  const onPressRef = useRef(onPress)
  onPressRef.current = onPress
  const handlersCache = useRef(new Map<NAV_ID_Type, NavMenuDragHandlers>())

  const clearLongPressTimer = useCallback(() => {
    if (timerRef.current != null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const clearWatchdog = useCallback(() => {
    if (watchdogRef.current != null) {
      clearInterval(watchdogRef.current)
      watchdogRef.current = null
    }
  }, [])

  const endGesture = useCallback(() => {
    clearLongPressTimer()
    clearWatchdog()
    const wasDragging = draggingRef.current
    activeRef.current = false
    draggingRef.current = false
    gestureIdRef.current = null
    setDraggingId(null)
    setPressingId(null)
    // 拖动过程中 moveNavMenu(..., false) 只改实时顺序，松手必须提交一次，
    // 否则重启后排序会丢失。
    if (wasDragging) persistNavMenuOrder()
  }, [clearLongPressTimer, clearWatchdog])

  useEffect(() => () => {
    clearLongPressTimer()
    clearWatchdog()
  }, [clearLongPressTimer, clearWatchdog])

  /** 只更新「最后一次触摸时间」，不重建定时器，避免每次 move 都创建 timer */
  const markTouch = useCallback(() => { lastTouchAtRef.current = Date.now() }, [])

  /** 15 秒完全没有任何触摸事件才兜底收尾，正常拖动中的停顿不会误伤 */
  const startWatchdog = useCallback(() => {
    clearWatchdog()
    markTouch()
    watchdogRef.current = setInterval(() => {
      if (!activeRef.current) {
        clearWatchdog()
        return
      }
      if (Date.now() - lastTouchAtRef.current > MAX_GESTURE_MS) endGesture()
    }, WATCHDOG_INTERVAL)
  }, [clearWatchdog, endGesture, markTouch])

  /** 挂在每个菜单项上：只报 id 与起点，不抢 responder */
  const getHandlers = useCallback((id: NAV_ID_Type): NavMenuDragHandlers => {
    const cached = handlersCache.current.get(id)
    if (cached) return cached
    const handlers: NavMenuDragHandlers = {
      onTouchStart: (e: GestureResponderEvent) => {
        // 多指 / 重入：已有手势进行中直接忽略
        if (activeRef.current) return
        activeRef.current = true
        gestureIdRef.current = id
        startYRef.current = e.nativeEvent.pageY
        startIndexRef.current = getNavMenuOrder().indexOf(id)
        startAtRef.current = Date.now()
        movedRef.current = false
        cancelledRef.current = false
        longPressedRef.current = false
        setPressingId(id)
        clearLongPressTimer()
        timerRef.current = setTimeout(() => {
          if (!activeRef.current || cancelledRef.current || movedRef.current) return
          draggingRef.current = true
          longPressedRef.current = true
          setPressingId(null)
          setDraggingId(id)
        }, LONG_PRESS_MS)
        startWatchdog()
      },
    }
    handlersCache.current.set(id, handlers)
    return handlers
  }, [clearLongPressTimer, startWatchdog])

  /** 挂在不参与重排的列表容器上 */
  const listTouchHandlers = useMemo(() => {
    const onTouchMove = (e: GestureResponderEvent) => {
      if (!activeRef.current) return
      markTouch()
      const dy = e.nativeEvent.pageY - startYRef.current

      if (!draggingRef.current) {
        // 长按还没到就明显移动 = 用户在滚动列表：取消长按、清按压反馈，
        // 这次手势完全交给 ScrollView，绝不会进入拖拽排序。
        if (Math.abs(dy) > MOVE_THRESHOLD) {
          movedRef.current = true
          cancelledRef.current = true
          clearLongPressTimer()
          setPressingId(null)
        }
        return
      }

      const current = getNavMenuOrder()
      const dragId = gestureIdRef.current
      if (!dragId) return
      const from = current.indexOf(dragId)
      if (from < 0) return
      const delta = Math.round(dy / itemHeightRef.current)
      let to = startIndexRef.current + delta
      if (to < 0) to = 0
      if (to > current.length - 1) to = current.length - 1
      if (to != from) moveNavMenu(from, to, false)
    }

    const onTouchEnd = () => {
      if (!activeRef.current) return
      const shouldClick = !draggingRef.current &&
        !movedRef.current &&
        !cancelledRef.current &&
        !longPressedRef.current &&
        Date.now() - startAtRef.current < LONG_PRESS_MS
      const id = gestureIdRef.current
      endGesture()
      if (shouldClick && id) onPressRef.current(id)
    }

    const onTouchCancel = () => {
      // ScrollView 抢手势 / 系统取消（例如来电）：不做点击，拖拽过仍要落盘
      if (activeRef.current) endGesture()
    }

    return {
      onTouchStart: () => { markTouch() },
      onTouchMove,
      onTouchEnd,
      onTouchCancel,
    }
  }, [clearLongPressTimer, endGesture, markTouch])

  /** 挂在每个菜单项上测量真实行高（兼容字号缩放） */
  const onItemLayout = useCallback((evt: LayoutChangeEvent) => {
    const height = evt.nativeEvent.layout.height
    if (height > 10) itemHeightRef.current = height
  }, [])

  return { draggingId, pressingId, getHandlers, onItemLayout, listTouchHandlers }
}
