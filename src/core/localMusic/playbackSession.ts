/**
 * 本地音乐播放会话。
 *
 * 目标：
 *  - 本地音乐页播放时形成独立队列，自动/手动切歌只在这个队列里走，
 *    绝不跳到主播放器的其它歌单；
 *  - 本地文件读不到（U 盘拔出 / 文件损坏）不算失败，会照常走联网找歌；
 *    只有「联网找歌也失败」才计一次失败；
 *  - 列表末尾循环回第一首；只有连续 MAX_CONSECUTIVE_FAILURES 首失败才停止播放。
 *
 * 本模块只保存状态，不 import 任何播放内核/播放器模块，避免循环依赖。
 * 跨模块通知用注册回调的方式完成。
 */
export const MAX_CONSECUTIVE_FAILURES = 3

let queue: LX.Music.MusicInfoLocal[] = []
let index = -1
let failures = 0
let active = false
let shuffle = false
let lastFailedSongId = ''
/** 记住用户上次选的播放模式；直接点列表歌曲时沿用 */
let preferredShuffle = false

export const setPreferredShuffle = (value: boolean) => { preferredShuffle = value }
export const getPreferredShuffle = () => preferredShuffle

/** 原生内核播放中报错（例如播放中拔 U 盘）时由 player.ts 注册处理 */
let nativeFailureHandler: (() => void) | null = null
export const registerNativeFailureHandler = (handler: (() => void) | null) => {
  nativeFailureHandler = handler
}
export const notifyNativeFailure = () => {
  const handler = nativeFailureHandler
  if (handler) handler()
}

/**
 * 原生内核切到新的一首时由 player.ts 注册处理：补封面与歌词。
 * 用回调而不是直接 import，避免 nativePlayer.ts ↔ player.ts 循环依赖。
 */
let sessionSongChangedHandler: ((song: LX.Music.MusicInfoLocal) => void) | null = null
export const registerSessionSongChangedHandler = (handler: ((song: LX.Music.MusicInfoLocal) => void) | null) => {
  sessionSongChangedHandler = handler
}
export const notifySessionSongChanged = (song: LX.Music.MusicInfoLocal) => {
  const handler = sessionSongChangedHandler
  if (handler) handler(song)
}

export const startLocalSession = (songs: LX.Music.MusicInfoLocal[], startIndex = 0, shuffleMode = preferredShuffle) => {
  queue = songs.slice()
  index = Math.max(0, Math.min(startIndex, queue.length - 1))
  failures = 0
  lastFailedSongId = ''
  shuffle = shuffleMode
  active = queue.length > 0
}

export const endLocalSession = () => {
  queue = []
  index = -1
  failures = 0
  lastFailedSongId = ''
  shuffle = false
  active = false
}

export const isLocalSessionShuffle = () => shuffle

/**
 * 删除歌曲后换成新列表，尽量保持当前正在播的那首不中断。
 * 返回新的索引，供调用方同步原生内核里的队列。
 */
export const updateLocalSessionQueue = (songs: LX.Music.MusicInfoLocal[]) => {
  if (!active) return -1
  if (!songs.length) {
    endLocalSession()
    return -1
  }
  const currentId = getLocalSessionCurrentId()
  queue = songs.slice()
  const found = currentId ? queue.findIndex(song => song.id == currentId) : -1
  index = found >= 0
    ? found
    : Math.max(0, Math.min(index, queue.length - 1))
  return index
}

export const isLocalSessionActive = () => active
export const getLocalSessionQueue = (): LX.Music.MusicInfoLocal[] => queue.slice()
export const getLocalSessionIndex = () => index
export const getLocalSessionSong = (targetIndex = index): LX.Music.MusicInfoLocal | null =>
  queue[targetIndex] ?? null
export const setLocalSessionIndex = (targetIndex: number) => { index = targetIndex }
export const getLocalSessionFailures = () => failures
export const hasSongInLocalSession = (songId: string) => queue.some(song => song.id == songId)

/**
 * 顺序播放：按列表循环（末尾回第一首、开头往前回最后一首）。
 * 随机播放：下一首随机取，且不会连续重复当前这首；上一首仍按列表往前。
 */
export const getNextLocalSessionIndex = (step = 1) => {
  if (!queue.length) return -1
  if (shuffle && step > 0 && queue.length > 1) {
    const offset = 1 + Math.floor(Math.random() * (queue.length - 1))
    return (index + offset) % queue.length
  }
  let next = index + step
  next = ((next % queue.length) + queue.length) % queue.length
  return next
}

/** 当前会话索引对应的歌曲 id，用于判断一次播放是否属于本会话 */
export const getLocalSessionCurrentId = () => queue[index]?.id ?? null

/**
 * 切到新的一首时重置「同一首歌失败去重」。
 * 否则列表循环回来又是同一首、或只有一首歌时，连续失败会被去重吞掉而不累加，
 * 导致永远达不到 3 次停止条件。
 */
export const resetLocalSessionFailureDedup = () => { lastFailedSongId = '' }

/** 一首歌真正播起来了，清空连续失败计数 */
export const markLocalSessionSuccess = () => {
  failures = 0
  lastFailedSongId = ''
}

/**
 * 记一次「这首歌连联网都找不到」的失败。
 * 同一首歌的多次错误（刷新 URL、换源重试）只算一次。
 * 返回是否还允许继续切下一首。
 */
export const markLocalSessionFailure = (songId?: string) => {
  if (!active) return false
  if (songId && songId == lastFailedSongId) return failures < MAX_CONSECUTIVE_FAILURES
  lastFailedSongId = songId ?? ''
  failures++
  return failures < MAX_CONSECUTIVE_FAILURES
}
