
import { saveLyric, saveMusicUrl } from '@/utils/data'
import { updateListMusics } from '@/core/list'
import {
  buildLyricInfo,
  getCachedLyricInfo,
  getOnlineOtherSourceLyricByLocal,
  getOnlineOtherSourceLyricInfo,
  getOnlineOtherSourceMusicUrl,
  getOnlineOtherSourceMusicUrlByLocal,
  getOnlineOtherSourcePicByLocal,
  getOnlineOtherSourcePicUrl,
  getOtherSource,
} from './utils'
import { getLocalFilePath } from '@/utils/music'
import { readLyric, readPic } from '@/utils/localMediaMetadata'
import { stat } from '@/utils/fs'
import { toast } from '@/utils/tools'
import { resolveLocalPlaybackUrl } from '@/core/localMusic/playbackCache'
import { appendRuntimeLog } from '@/core/localMusic/runtimeLog'

/**
 * 已确认失效的本地路径（U 盘拔出 / 文件删除 / SAF 授权失效）。
 *
 * 播放一首本地歌时，播放器会并行调用 getMusicUrl / getPicPath / getLyricInfo，
 * 三者都会尝试按路径读文件（readPic、readLyric、stat）。文件已失效时这些
 * 原生读取是「扫描后拔盘、首次联网找歌」崩溃的可疑来源，而且它们本来也
 * 不可能成功。这里统一标记，让整条在线兜底链完全跳过本地文件读取。
 */
const invalidLocalPaths = new Set<string>()
const isPathInvalid = (path: string) => !!path && invalidLocalPaths.has(path)
const markLocalPathInvalid = (path: string) => {
  if (!path) return
  invalidLocalPaths.add(path)
  if (invalidLocalPaths.size > 200) invalidLocalPaths.clear()
}
const markLocalPathValid = (path: string) => { if (path) invalidLocalPaths.delete(path) }

const getOtherSourceByLocal = async<T>(musicInfo: LX.Music.MusicInfoLocal, handler: (infos: LX.Music.MusicInfoOnline[]) => Promise<T>) => {
  let result: LX.Music.MusicInfoOnline[] = []
  result = await getOtherSource(musicInfo)
  if (result.length) try { return await handler(result) } catch {}
  if (musicInfo.name.includes('-')) {
    const [name, singer] = musicInfo.name.split('-').map(val => val.trim())
    result = await getOtherSource({
      ...musicInfo,
      name,
      singer,
    }, true)
    if (result.length) try { return await handler(result) } catch {}
    result = await getOtherSource({
      ...musicInfo,
      name: singer,
      singer: name,
    }, true)
    if (result.length) try { return await handler(result) } catch {}
  }
  const pathParts = musicInfo.meta.filePath.split(/\/|\\/)
  // 文件已失效时不再对 U 盘路径做 stat，直接用路径末段当文件名去搜索
  let fileName = isPathInvalid(musicInfo.meta.filePath)
    ? pathParts[pathParts.length - 1]
    : (await stat(musicInfo.meta.filePath).catch(() => ({ name: null }))).name ?? pathParts[pathParts.length - 1]
  if (fileName) {
    fileName = fileName.substring(0, fileName.lastIndexOf('.'))
    if (fileName != musicInfo.name) {
      if (fileName.includes('-')) {
        const [name, singer] = fileName.split('-').map(val => val.trim())
        result = await getOtherSource({
          ...musicInfo,
          name,
          singer,
        }, true)
        if (result.length) try { return await handler(result) } catch {}
        result = await getOtherSource({
          ...musicInfo,
          name: singer,
          singer: name,
        }, true)
      } else {
        result = await getOtherSource({
          ...musicInfo,
          name: fileName,
          singer: '',
        }, true)
      }
      if (result.length) try { return await handler(result) } catch {}
    }
  }

  throw new Error('source not found')
}

interface GetMusicUrlOptions {
  musicInfo: LX.Music.MusicInfoLocal
  isRefresh: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
  allowToggleSource?: boolean
}

/** 记录真正返回给播放器的地址，供「本地播放诊断」核对，避免与实际链路脱节 */
export const getMusicUrl = async(options: GetMusicUrlOptions): Promise<string> => {
  try {
    const url = await resolveMusicUrl(options)
    appendRuntimeLog(`本地歌曲 URL: ${url}`)
    return url
  } catch (err: any) {
    appendRuntimeLog(`本地歌曲取 URL 失败: ${err?.message ?? String(err)}`)
    throw err
  }
}

const resolveMusicUrl = async({ musicInfo, isRefresh, allowToggleSource = true, onToggleSource = () => {} }: GetMusicUrlOptions): Promise<string> => {
  /**
   * 「本地音乐」页面扫描入库的歌曲：优先本地播放，文件确实读不到时才让下面的
   * 在线兜底接管（联网找歌）。两条路并存，不互相取消。
   *
   * 低版本车机对 U 盘路径的 stat/exists 会误报失败，所以这里不依赖它们，
   * 改用「能否把单曲复制到私有缓存」来判断文件是否真的可读。
   */
  let localUnavailable = false
  if (musicInfo.meta.fromLocalLibrary) {
    const local = await resolveLocalPlaybackUrl(musicInfo.meta.filePath)
    if (local) {
      markLocalPathValid(musicInfo.meta.filePath) // U 盘重新插回后自动恢复本地播放
      return local
    }
    // 本地文件已确认读不到（U 盘拔出 / 文件删除 / SAF 授权失效）：
    // 标记后跳过下面所有本地读取，直接进入在线找歌。
    markLocalPathInvalid(musicInfo.meta.filePath)
    localUnavailable = true
    appendRuntimeLog('本地文件不可用，转在线找歌')
  }

  if (!isRefresh && !localUnavailable) {
    const path = await getLocalFilePath(musicInfo)
    if (path) return path
    // 本地文件读不到，接下来会尝试在线匹配（歌词、封面也保持联网）
    if (musicInfo.meta.filePath && !musicInfo.meta.filePath.startsWith('content://')) {
      toast(global.i18n.t('local_music_play_local_missing'), 'long')
    }
  }

  try {
    return await getOnlineOtherSourceMusicUrlByLocal(musicInfo, isRefresh).then(({ url, quality, isFromCache }) => {
      if (!isFromCache) void saveMusicUrl(musicInfo, quality, url)
      return url
    })
  } catch {}

  if (!allowToggleSource) throw new Error('failed')

  onToggleSource()
  return getOtherSourceByLocal(musicInfo, async(otherSource) => {
    return getOnlineOtherSourceMusicUrl({ musicInfos: [...otherSource], onToggleSource, isRefresh }).then(({ url, quality: targetQuality, musicInfo: targetMusicInfo, isFromCache }) => {
      // saveLyric(musicInfo, data.lyricInfo)
      if (!isFromCache) void saveMusicUrl(targetMusicInfo, targetQuality, url)

      // TODO: save url ?
      return url
    })
  })
}

export const getPicUrl = async({ musicInfo, listId, isRefresh, skipFilePic, onToggleSource = () => {} }: {
  musicInfo: LX.Music.MusicInfoLocal
  listId?: string | null
  isRefresh: boolean
  skipFilePic?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<string> => {
  appendRuntimeLog(isPathInvalid(musicInfo.meta.filePath) ? '封面: 跳过失效本地文件，走在线匹配' : '封面: 读取内嵌封面')
  if (!isRefresh && !skipFilePic && !isPathInvalid(musicInfo.meta.filePath)) {
    let pic = await readPic(musicInfo.meta.filePath).catch(() => null)
    if (pic) {
      if (pic.startsWith('/')) pic = `file://${pic}`
      return pic
    }

    if (musicInfo.meta.picUrl) return musicInfo.meta.picUrl
  }

  try {
    return await getOnlineOtherSourcePicByLocal(musicInfo).then(({ url }) => {
      return url
    })
  } catch {}

  onToggleSource()
  return getOtherSourceByLocal(musicInfo, async(otherSource) => {
    return getOnlineOtherSourcePicUrl({ musicInfos: [...otherSource], onToggleSource, isRefresh }).then(({ url, musicInfo: targetMusicInfo, isFromCache }) => {
      if (listId) {
        musicInfo.meta.picUrl = url
        void updateListMusics([{ id: listId, musicInfo }])
      }

      return url
    })
  })
}

export const parseLyric = (lrc: string): LX.Music.LyricInfo => {
  const verifyAwlrc = (lrc: string) => {
    return /(?:^|\s*)\[\d+:\d+(?:\.\d+)]<\d+,\d+>.+$/m.test(lrc)
  }
  const verifylrc = (lrc: string) => {
    return /(?:^|\s*)\[\d+:\d+(?:\.\d+)].+$/m.test(lrc)
  }
  const lrcTags = {
    awlrc: {
      name: 'lxlyric',
      verify: verifyAwlrc,
    },
    lrc: {
      name: 'lyric',
      verify: verifylrc,
    },
    tlrc: {
      name: 'tlyric',
      verify: verifylrc,
    },
    rlrc: {
      name: 'rlyric',
      verify: verifylrc,
    },
  } as const
  const tagRxp = /(?:^|\n\s*)\[awlrc:([^\]]+)]/i
  const lrcRxp = /^(lrc|awlrc|tlrc|rlrc):([^,]+)$/i
  const parse = (content: string) => {
    const lyricInfo: Partial<LX.Music.LyricInfo> = {}
    const lrcs = content.trim().split(',')
    for (const lrc of lrcs) {
      const result = lrcRxp.exec(lrc.trim())
      if (!result) continue
      const target = lrcTags[result[1].toLowerCase() as 'tlrc' | 'rlrc' | 'lrc' | 'awlrc']
      if (!target) continue
      const data = Buffer.from(result[2], 'base64').toString('utf-8').trim()
      if (target.verify(data)) lyricInfo[target.name] = data
    }
    return lyricInfo
  }
  let parsedInfo: Partial<LX.Music.LyricInfo> = {}
  let lyric = lrc.replace(tagRxp, (_: string, p1: string) => {
    parsedInfo = parse(p1)
    return ''
  }).trim()
  return { lyric, ...parsedInfo }
}

const getMusicFileLyric = async(filePath: string) => {
  const lyric = await readLyric(filePath).catch(() => null)
  if (!lyric) return null
  return parseLyric(lyric)
}
export const getLyricInfo = async({ musicInfo, isRefresh, skipFileLyric, onToggleSource = () => {} }: {
  musicInfo: LX.Music.MusicInfoLocal
  skipFileLyric?: boolean
  isRefresh: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<LX.Player.LyricInfo> => {
  appendRuntimeLog(isPathInvalid(musicInfo.meta.filePath) ? '歌词: 跳过失效本地文件，走在线匹配' : '歌词: 读取内嵌歌词')
  if (!isRefresh && !skipFileLyric) {
    // const lyricInfo = await getCachedLyricInfo(musicInfo)
    // if (lyricInfo?.rawlrcInfo.lyric && lyricInfo.lyric != lyricInfo.rawlrcInfo.lyric) {
    //   // 存在已编辑歌词
    //   return buildLyricInfo(lyricInfo)
    // }

    // 尝试读取文件内歌词（文件已失效时跳过，避免原生读取崩溃）
    if (!isPathInvalid(musicInfo.meta.filePath)) {
      const rawlrcInfo = await getMusicFileLyric(musicInfo.meta.filePath)
      if (rawlrcInfo) return buildLyricInfo(rawlrcInfo)
    }

    const lyricInfo = await getCachedLyricInfo(musicInfo)
    if (lyricInfo?.lyric) return buildLyricInfo(lyricInfo)
  }

  try {
    // eslint-disable-next-line @typescript-eslint/promise-function-async
    return await getOnlineOtherSourceLyricByLocal(musicInfo, isRefresh).then(({ lyricInfo, isFromCache }) => {
      if (!isFromCache) void saveLyric(musicInfo, lyricInfo)
      return buildLyricInfo(lyricInfo)
    })
  } catch {}

  onToggleSource()
  return getOtherSourceByLocal(musicInfo, async(otherSource) => {
    return getOnlineOtherSourceLyricInfo({ musicInfos: [...otherSource], onToggleSource, isRefresh }).then(async({ lyricInfo, musicInfo: targetMusicInfo, isFromCache }) => {
      void saveLyric(musicInfo, lyricInfo)

      if (isFromCache) return buildLyricInfo(lyricInfo)
      void saveLyric(targetMusicInfo, lyricInfo)

      return buildLyricInfo(lyricInfo)
    })
  })
}
