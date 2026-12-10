import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { getPicPath } from '@/core/music'

/**
 * 列表歌曲封面加载服务。
 *
 * 列表里每行都要显示封面，但取封面可能涉及读内嵌图片或联网匹配，
 * 不能让几百首歌同时发请求。这里做：
 *  - 已有 meta.picUrl 直接用，零请求；
 *  - 内存缓存结果（含「确认没有封面」的 null），同一首只请求一次；
 *  - 并发上限 + 单请求超时，慢请求不阻塞后面行的封面；
 *  - 订阅式 hook，封面到达时只重渲染对应那一行的组件。
 * FlatList 只渲染可见项，所以天然只加载屏幕上看得到的歌。
 */
type SongInfo = LX.Music.MusicInfo | LX.Download.ListItem

const MAX_CONCURRENCY = 3
const REQUEST_TIMEOUT = 8000

const cache = new Map<string, string | null>()
const requested = new Set<string>()
const listeners = new Map<string, Set<() => void>>()
const queue: Array<{ id: string, musicInfo: SongInfo }> = []
let activeCount = 0

const notify = (id: string) => {
  const set = listeners.get(id)
  if (set) for (const fn of set) fn()
}

const pump = () => {
  while (activeCount < MAX_CONCURRENCY && queue.length) {
    const task = queue.shift()!
    activeCount++
    const request = getPicPath({ musicInfo: task.musicInfo, isRefresh: false })
    const timeout = new Promise<never>((_resolve, reject) => {
      setTimeout(() => { reject(new Error('song pic timeout')) }, REQUEST_TIMEOUT)
    })
    void Promise.race([request, timeout])
      .then(url => { cache.set(task.id, url || null) })
      .catch(() => { cache.set(task.id, null) })
      .finally(() => {
        activeCount--
        notify(task.id)
        pump()
      })
  }
}

export const requestSongPic = (musicInfo: SongInfo) => {
  const id = musicInfo.id
  if (!id || cache.has(id) || requested.has(id)) return
  const existing = 'progress' in musicInfo
    ? musicInfo.metadata.musicInfo.meta.picUrl
    : musicInfo.meta.picUrl
  if (existing) {
    cache.set(id, existing)
    notify(id)
    return
  }
  requested.add(id)
  queue.push({ id, musicInfo })
  pump()
}

/** 列表行用：返回封面 URL，没有则用 null（由 Image 显示占位图） */
export const useSongPic = (musicInfo: SongInfo | null | undefined): string | null => {
  const id = musicInfo?.id ?? ''
  const subscribe = useCallback((fn: () => void) => {
    if (!id) return () => {}
    let set = listeners.get(id)
    if (!set) {
      set = new Set()
      listeners.set(id, set)
    }
    set.add(fn)
    return () => {
      const current = listeners.get(id)
      if (!current) return
      current.delete(fn)
      if (!current.size) listeners.delete(id)
    }
  }, [id])
  const getSnapshot = useCallback(() => cache.get(id) ?? null, [id])

  useEffect(() => {
    if (musicInfo && id) requestSongPic(musicInfo)
    // 只按 id 触发：同一首歌对象引用变化不应重复发起封面请求
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
