import { useSyncExternalStore } from 'react'
import { NativeEventEmitter, NativeModules, Platform } from 'react-native'
import playerAction from '@/store/player/action'
import settingState from '@/store/setting/state'
import { isLowApiDevice, LIST_IDS } from '@/config/constant'
import {
  isLocalSessionActive,
  markLocalSessionSuccess,
  notifyNativeFailure,
  notifySessionSongChanged,
  setLocalSessionIndex,
} from '@/core/localMusic/playbackSession'

/**
 * 播放内核选择：
 * - API 22 及以下（GKUI Android 5.1 车机）默认用原生 android.media.MediaPlayer：
 *   该车机的 Media3 既解不了 FLAC/WAV，也对 U 盘数据源卡在缓冲中；
 * - 高版本一律 Media3（手机上原生内核无法播放 SAF 授权路径的本地歌曲），
 *   设置页也不显示切换项；
 * - 低版本用户可在「播放设置 → 播放内核」手动切回 Media3。
 * 该设置与设备能力绑定，不参与设置数据的导入导出。
 */

interface NativeAudioNativeModule {
  play?: (paths: string[], startIndex: number, shuffle: boolean) => Promise<boolean>
  updateQueue?: (paths: string[], currentIndex: number) => Promise<boolean>
  toggle?: () => Promise<boolean>
  next?: () => Promise<void>
  prev?: () => Promise<void>
  seek?: (ms: number) => Promise<void>
  stop?: () => Promise<void>
  getLog?: () => Promise<string>
}

const mod = NativeModules.NativeAudioModule as NativeAudioNativeModule | undefined

export const hasNativeAudio = () =>
  Platform.OS == 'android' && typeof mod?.play == 'function'

export interface NativeAudioState {
  index: number
  isPlaying: boolean
  /** 毫秒（MediaPlayer 原生单位） */
  position: number
  duration: number
  error: string
}

let state: NativeAudioState = {
  index: -1,
  isPlaying: false,
  position: 0,
  duration: 0,
  error: '',
}
const stateListeners = new Set<() => void>()
const emitState = () => { for (const listener of stateListeners) listener() }
const subscribeState = (listener: () => void) => {
  stateListeners.add(listener)
  return () => { stateListeners.delete(listener) }
}
const getState = () => state

export const useNativeAudioState = (): NativeAudioState =>
  useSyncExternalStore(subscribeState, getState, getState)

/** 低版本按「播放内核」设置决定本地播放是否走原生 MediaPlayer，高版本恒为 Media3 */
export const shouldUseCompatPlayback = () =>
  isLowApiDevice() && settingState.setting['player.audioEngine'] != 'media3' && hasNativeAudio()

/** 值固定，保留 hook 形式供页面使用 */
export const useCompatPlayback = (): boolean => shouldUseCompatPlayback()

/** 原生内核当前是否正在播（用于把播放控制按钮转发过来） */
export const isCompatPlaying = () => shouldUseCompatPlayback() && state.index >= 0
export const isNativePlaying = () => isCompatPlaying() && state.isPlaying

/**
 * 把原生内核的状态写进全局 playerState，让**原本的播放条**显示
 * 歌名 / 歌手 / 时间 / 播放状态 / 错误提示，不再需要额外自建播放条。
 * 只写 UI 状态，不触碰 TrackPlayer，避免两个播放器互相干扰。
 */
let currentSongs: LX.Music.MusicInfoLocal[] = []
let syncedSongId = ''

const syncPlayerBar = () => {
  if (!isCompatPlaying()) return
  const song = currentSongs[state.index]
  if (!song) return
  if (song.id != syncedSongId) {
    syncedSongId = song.id
    playerAction.setPlayMusicInfo(LIST_IDS.PLAY_LATER, song, true)
    playerAction.setMusicInfo({
      id: song.id,
      name: song.name,
      singer: song.singer,
      album: song.meta.albumName ?? '',
      pic: song.meta.picUrl || null,
      lrc: null,
      tlrc: null,
      rlrc: null,
      lxlrc: null,
      rawlrc: null,
    })
    // 只清状态不够：播放详情页订阅的是 lyricUpdated / picUpdated 事件，
    // 不发事件就会一直显示上一首在线歌的歌词和封面。
    global.app_event.picUpdated()
    global.app_event.lyricUpdated()
    // 再异步补这一首的封面与歌词（本地内嵌，没有则联网匹配）
    notifySessionSongChanged(song)
  }
  playerAction.setIsPlay(state.isPlaying)
  playerAction.setStatusText(state.error || '')
  // 全局播放状态里的进度单位是秒，MediaPlayer 上报的是毫秒
  if (state.duration > 0) playerAction.setMaxplayTime(Math.floor(state.duration / 1000))
  playerAction.setNowPlayTime(Math.floor(state.position / 1000))
}

let nativeWasPlaying = false
if (hasNativeAudio()) {
  const emitter = new NativeEventEmitter(NativeModules.NativeAudioModule)
  emitter.addListener('onNativeAudioState', (e: Partial<NativeAudioState>) => {
    const hadBeenPlaying = nativeWasPlaying
    state = {
      index: typeof e.index == 'number' ? e.index : state.index,
      isPlaying: !!e.isPlaying,
      position: typeof e.position == 'number' ? e.position : state.position,
      duration: typeof e.duration == 'number' ? e.duration : state.duration,
      error: e.error ?? '',
    }
    nativeWasPlaying = state.isPlaying
    emitState()
    syncPlayerBar()

    if (!isLocalSessionActive()) return
    // index=-1 是 nativeStop 发出的，不能把会话索引冲掉
    if (typeof e.index == 'number' && e.index >= 0) setLocalSessionIndex(e.index)
    if (state.error) {
      // 只有「已经播起来之后」的失败才需要接管（例如播放中拔 U 盘）；
      // 点歌时文件读不到会由 nativePlaySongs 返回 false 的调用方处理，避免重复切歌。
      if (hadBeenPlaying) notifyNativeFailure()
    } else if (state.isPlaying) {
      markLocalSessionSuccess()
    }
  })
  emitter.addListener('onNativeAudioProgress', (e: { position?: number, duration?: number }) => {
    state = {
      ...state,
      position: typeof e.position == 'number' ? e.position : state.position,
      duration: typeof e.duration == 'number' ? e.duration : state.duration,
    }
    emitState()
    syncPlayerBar()
  })
}

/** 返回 false 表示本地文件打不开，调用方应回退到原播放器（联网找歌） */
export const nativePlay = async(paths: string[], startIndex = 0, shuffle = false): Promise<boolean> => {
  if (!hasNativeAudio()) return false
  try {
    return !!(await mod!.play!(paths, startIndex, shuffle))
  } catch {
    return false
  }
}

/** 本地音乐页入口：同时保存歌曲对象，供全局播放条显示 */
export const nativePlaySongs = async(songs: LX.Music.MusicInfoLocal[], startIndex = 0, shuffle = false): Promise<boolean> => {
  currentSongs = songs
  syncedSongId = ''
  const ok = await nativePlay(songs.map(song => song.meta.filePath), startIndex, shuffle)
  if (!ok) syncedSongId = '' // 交给原播放器接管
  return ok
}

/** 删除歌曲后替换原生队列，不重启当前播放 */
export const nativeUpdateQueue = (songs: LX.Music.MusicInfoLocal[], currentIndex: number) => {
  // 播放条按索引从这份数组取歌名，必须一起换，否则切歌会显示已删除的歌
  currentSongs = songs
  void mod?.updateQueue?.(songs.map(song => song.meta.filePath), currentIndex)
}

export const nativeToggle = () => { void mod?.toggle?.() }
export const nativeNext = () => { void mod?.next?.() }
export const nativePrev = () => { void mod?.prev?.() }
export const nativeSeek = (ms: number) => { void mod?.seek?.(ms) }
export const nativeStop = () => { void mod?.stop?.() }
export const getNativeAudioLog = async(): Promise<string> => {
  try {
    return (await mod?.getLog?.()) ?? '（无日志）'
  } catch {
    return '（读取日志失败）'
  }
}
