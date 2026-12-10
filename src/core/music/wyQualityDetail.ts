import { sizeFormate } from '@/utils'

/**
 * 网易云搜索 / 歌单接口只返回 128k / 320k / flac / flac24bit 四档，
 * 臻品全景声、臻品母带需要额外查官方「歌曲音质详情」接口才能拿到。
 * 参考分支 lx-lxwalnut 的 fetchAndApplyDetailedQuality 也是这么做的，
 * 这里按当前项目的数据结构实现一个轻量版本：只补音质 + 文件大小，
 * 不改列表数据、不写播放器状态，失败时静默退回原有音质。
 */
const DETAIL_URL = 'https://music.163.com/api/song/music/detail/get?songId='

export interface ExtraQuality {
  type: string
  size: string | null
}

const cache = new Map<string, ExtraQuality[]>()
const pending = new Map<string, Promise<ExtraQuality[]>>()

const parseSongId = (raw: unknown): string => {
  const text = String(raw ?? '').trim()
  // 自定义源脚本可能给纯数字、wy_123456、或带其他前后缀的 id，
  // 这里直接取第一段连续数字，尽量覆盖各种入口（搜索 / 歌单 / 排行榜 / 我的列表）
  const matched = /\d{3,}/.exec(text)
  return matched ? matched[0] : ''
}

const pushSize = (list: ExtraQuality[], type: string, value: unknown) => {
  const size = typeof value == 'number' && value > 0 ? sizeFormate(value) : null
  if (size) list.push({ type, size })
}

const request = async(songId: string): Promise<ExtraQuality[]> => {
  const controller = new AbortController()
  const timer = setTimeout(() => { controller.abort() }, 8000)
  try {
    const resp = await fetch(DETAIL_URL + songId, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/60.0.3112.90 Safari/537.36',
        origin: 'https://music.163.com',
        Referer: 'https://music.163.com/',
      },
      signal: controller.signal,
    })
    if (resp.status != 200) return []
    const body = await resp.json()
    if (body?.code != 200 || !body.data) return []
    const data = body.data
    const result: ExtraQuality[] = []
    const sizeOf = (...keys: string[]): number | null => {
      for (const key of keys) {
        const value = data[key]?.size
        if (typeof value == 'number' && value > 0) return value
      }
      return null
    }
    // l / m 都是 128k，h 是 320k，sq 是无损；sk 码率与 sq 接近，作为 FLAC 备选。
    // 实测很多歌曲 hr / je / jm 为 null（没有对应资源），此时不补大小，
    // 交给弹窗按已知档位估算并标注「约」。
    pushSize(result, '128k', sizeOf('l', 'm'))
    pushSize(result, '320k', sizeOf('h'))
    pushSize(result, 'flac', sizeOf('sq', 'sk'))
    pushSize(result, 'hires', sizeOf('hr'))
    // je / db 为臻品全景声（不同接口版本字段名不同），jm 为臻品母带
    pushSize(result, 'atmos', sizeOf('je', 'db'))
    pushSize(result, 'master', sizeOf('jm'))
    return result
  } catch {
    return []
  } finally {
    clearTimeout(timer)
  }
}

/** 拉取一首网易云歌曲的完整音质列表；按 songId 缓存并合并并发请求 */
export const fetchWyQualityDetail = async(musicInfo: LX.Music.MusicInfoOnline): Promise<ExtraQuality[]> => {
  if (musicInfo.source != 'wy') return []
  const songId = parseSongId(musicInfo.meta.songId)
  if (!songId) return []
  const cached = cache.get(songId)
  if (cached) return cached
  const inflight = pending.get(songId)
  if (inflight) return inflight

  const task = request(songId).then(result => {
    // 只有真正拿到数据才缓存，网络失败下次打开会重试
    if (result.length) cache.set(songId, result)
    pending.delete(songId)
    return result
  })
  pending.set(songId, task)
  return task
}

/** 把补全音质合并进歌曲 meta，下载任务保存后才带完整 _qualitys */
export const mergeQualityDetail = (
  musicInfo: LX.Music.MusicInfoOnline,
  extra: ExtraQuality[],
): LX.Music.MusicInfoOnline => {
  if (!extra.length) return musicInfo
  const meta: LX.Music.MusicInfoMeta_online = musicInfo.meta as LX.Music.MusicInfoMeta_online
  const qualitys: LX.Music.MusicQualityType[] = Array.isArray(meta.qualitys) ? [...meta.qualitys] : []
  const _qualitys: Record<string, { size: string | null }> = { ...(meta._qualitys ?? {}) }
  for (const item of extra) {
    if (!_qualitys[item.type]) _qualitys[item.type] = { size: item.size }
    if (!qualitys.some(q => q.type == item.type)) {
      qualitys.push({ type: item.type as LX.Quality, size: item.size })
    }
  }
  // 联合类型展开后 source 会被收窄，这里用变量承接断言（避免对象字面量直接断言）
  const merged = { ...musicInfo, meta: { ...meta, qualitys, _qualitys } }
  return merged as LX.Music.MusicInfoOnline
}
