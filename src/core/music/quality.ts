import type { Message } from '@/lang'
import { isLowApiDevice } from '@/config/constant'
import settingState from '@/store/setting/state'

/**
 * 界面统一展示的 7 档音质（从低到高）。
 * 参考分支 lx-lxwalnut 的音质定义，但保留当前项目音源 SDK 仍在使用的旧 key
 * （flac24bit / 192k / ape / wav），通过下面的映射互相转换，避免改动 SDK。
 */
export const DISPLAY_QUALITIES: readonly LX.Quality[] = [
  '128k', '320k', 'flac', 'hires', 'atmos', 'atmos_plus', 'master',
]

/**
 * 从高到低的完整音质梯度，包含旧 SDK 的 key。
 * 偏好音质从它在梯度里的位置往后找第一个「这首歌实际支持」的音质，
 * 所以选 Hires 时会自动落到 SDK 里的 flac24bit，选 Atmos 而歌曲不支持时
 * 也会依次降级到 hires / flac24bit / flac / 320k，不会直接掉到 128k。
 */
export const QUALITY_RANK: readonly LX.Quality[] = [
  'master', 'atmos_plus', 'atmos', 'hires', 'flac24bit', 'flac', 'wav', 'ape', '320k', '192k', '128k',
]

/** SDK / 旧数据里的音质 key → 界面标准音质 */
export const normalizeQuality = (type: string): LX.Quality => {
  switch (type) {
    case 'flac24bit':
    case 'flac32bit': return 'hires'
    case 'effect': return 'atmos'
    case 'effect_plus': return 'atmos_plus'
    default: return type as LX.Quality
  }
}

/** 无损 / 高解析档位（normalizeQuality 之后的界面标准 key） */
const LOSSLESS_QUALITIES: readonly string[] = [
  'flac', 'hires', 'atmos', 'atmos_plus', 'master', 'wav', 'ape',
]

export const isLosslessQuality = (quality: LX.Quality): boolean =>
  LOSSLESS_QUALITIES.includes(normalizeQuality(quality))

/**
 * 在线播放音质钳制：低版本车机的 Media3 解码不了 FLAC/WAV 等无损格式
 * （GKUI Android 5.1 实测 128K/320K 正常、无损报 extractor 读不到流），
 * 播放链路一律降到 320k。只作用于播放：下载仍可保留无损档位，
 * 下载下来的文件由设备本地播放路径处理。
 *
 * 可通过「播放设置 → 在线播放自动使用 320K」关闭；关闭后按所选音质直连，
 * 用户需自行承担高品质歌曲无法播放的风险。老版本升级时设置合并会补上默认 true。
 */
export const clampOnlinePlayQuality = (quality: LX.Quality): LX.Quality =>
  isLowApiDevice() &&
  settingState.setting['player.lowApiQualityLimit'] &&
  isLosslessQuality(quality)
    ? '320k'
    : quality

/** 界面标准音质 → 请求音源时能识别的 key（新音质在当前 SDK 里对应旧字段） */
export const toSdkQuality = (quality: LX.Quality): LX.Quality => {
  switch (quality) {
    case 'hires': return 'flac24bit'
    case 'atmos': return 'effect'
    case 'atmos_plus': return 'effect_plus'
    default: return quality
  }
}

/**
 * 旧版自定义音源脚本声明的是 flac24bit / effect / effect_plus，
 * 新版脚本声明的是 hires / atmos / atmos_plus / master。
 * 下载请求必须按「当前音源脚本实际声明的 key」传，否则拿不到高音质 URL。
 */
export const resolveRequestQuality = (
  musicInfo: LX.Music.MusicInfoOnline,
  quality: LX.Quality,
  rawQuality?: LX.Quality,
): LX.Quality => {
  const list = global.lx.qualityList?.[musicInfo.source] as LX.Quality[] | undefined
  const candidates: LX.Quality[] = []
  const push = (q?: LX.Quality) => { if (q && !candidates.includes(q)) candidates.push(q) }
  // 依次尝试：歌曲原始 key → 界面标准 key → 旧 SDK key → 归一化后的新 key
  push(rawQuality)
  push(quality)
  push(toSdkQuality(quality))
  push(normalizeQuality(quality))

  if (Array.isArray(list) && list.length) {
    const normalizedList = list.map(q => normalizeQuality(q))
    for (const q of candidates) {
      if ((list as string[]).includes(q)) return q
      // 脚本声明的是旧 key、请求用的是新 key（或相反）时，按归一化档位匹配
      const idx = normalizedList.findIndex(declared => declared == normalizeQuality(q))
      if (idx >= 0) return list[idx]
    }
    // 音源没声明这个档位时，仍按界面 key 请求，让音源自己决定是否降级
    return rawQuality ?? quality
  }
  return rawQuality ?? candidates[candidates.length - 1] ?? quality
}

/**
 * 判断歌曲是否支持某档位，兼容新旧 key。
 * SDK / 旧脚本写入的是 flac24bit / effect / effect_plus，
 * 界面与新脚本用的是 hires / atmos / atmos_plus。
 */
export const hasSongQuality = (musicInfo: LX.Music.MusicInfoOnline, quality: LX.Quality): boolean => {
  const _qualitys = (musicInfo.meta as LX.Music.MusicInfoMeta_online)._qualitys
  if (!_qualitys) return false
  const target = normalizeQuality(quality)
  if (_qualitys[quality]) return true
  return Object.keys(_qualitys).some(key => normalizeQuality(key) == target)
}

/** 音质文案的 i18n 键 */
export const qualityLabelKey = (quality: LX.Quality) => ('quality_' + quality) as keyof Message

/** 下载文件的扩展名：无损/高解析按 flac，wav/ape 用各自格式，其余按 mp3 */
export const qualityFileExt = (quality: LX.Quality): string => {
  switch (normalizeQuality(quality)) {
    case 'flac':
    case 'hires':
    case 'atmos':
    case 'atmos_plus':
    case 'master': return 'flac'
    case 'wav': return 'wav'
    case 'ape': return 'ape'
    default: return 'mp3'
  }
}

export interface QualityOption {
  /** 标准化后的展示音质 */
  quality: LX.Quality
  /** 音源脚本返回的原始 key，下载时优先用它请求 URL */
  requestQuality: LX.Quality
  label: keyof Message
  /** 未收录的档位原文，用于兜底显示 */
  raw: string
  /** 是否是没有现成文案的未知档位 */
  unknown: boolean
  /** 音源给出的真实文件大小；没有就为 null（不编造、不估算） */
  size: string | null
  /** 真实大小对应的字节数，用于下载完成后校验是否降级 */
  sizeBytes: number | null
}

/** 解析 "15.42 MiB" / "15.42M" / "16173226" 这类大小文本为字节数 */
export const parseSizeText = (text: string): number | null => {
  const matched = /^\s*([\d.]+)\s*(B|KiB|MiB|GiB|KB|MB|GB|K|M|G)?\s*$/i.exec(text)
  if (!matched) return null
  const value = Number(matched[1])
  if (!Number.isFinite(value) || value <= 0) return null
  const unit = (matched[2] ?? 'B').toLowerCase()
  const factor = unit.startsWith('g') ? 1024 ** 3
    : unit.startsWith('m') ? 1024 ** 2
      : unit.startsWith('k') ? 1024
        : 1
  return value * factor
}

/** 有效大小：过滤咪咕等音源「没有数据」时塞进来的 '0 B' / '0' / '0.00 MiB' */
const validSize = (size: unknown): string | null => {
  if (typeof size != 'string' || !size.trim()) return null
  return parseSizeText(size) ? size.trim() : null
}

/** 有文案的音质键（其余未知档位直接用原始 key 当文字） */
const LABELED_QUALITIES: readonly string[] = [
  ...DISPLAY_QUALITIES, '192k', 'ape', 'wav',
]

/**
 * 整理可下载音质选项：只列音源明确提供、且带真实大小的档位。
 *
 * 参考分支 lx-lxwalnut 的下载弹窗就是直接遍历 musicInfo.meta.qualitys，
 * 它的 SDK 按接口返回的 size != 0 逐档加入，因此天然只显示「实际可下」的
 * 音质与真实大小。之前这里列全 7 档 + 估算大小，导致选「臻品母带」实际
 * 下到 128K、界面却仍标母带，属于误导，现予回退。
 *
 * 数据来源：歌曲 qualitys 数组、_qualitys、以及 wy 官方详情接口补全
 * （详情接口只在确实拿到真实 size 时才补档位）。
 */
export const getAvailableQualities = (
  musicInfo: LX.Music.MusicInfoOnline,
  extra?: Array<{ type: string, size: string | null }>,
): QualityOption[] => {
  const map = new Map<LX.Quality, { requestQuality: LX.Quality, size: string | null }>()
  const add = (raw: string, size: unknown) => {
    const q = normalizeQuality(raw)
    if (!q) return
    const clean = validSize(size)
    const prev = map.get(q)
    // 详情接口带真实 size，优先级高于搜索列表
    if (!prev || (!prev.size && clean)) map.set(q, { requestQuality: raw as LX.Quality, size: clean })
  }

  const meta = musicInfo.meta as LX.Music.MusicInfoMeta_online
  if (Array.isArray(meta.qualitys)) {
    for (const item of meta.qualitys) add(String(item.type), item.size)
  }
  if (extra) {
    // 参考分支 lx-lxwalnut 的 wy 详情补全（fetchAndApplyDetailedQuality /
    // quality_detail.js）把官方接口返回的 jm→master、je/db→atmos 连同真实
    // 文件大小直接追加进 meta.qualitys，弹窗再原样遍历，**不做 qualityList
    // 声明过滤**。之前这里按脚本声明过滤，把「臻品母带」整档挡掉了，
    // 导致同一首歌比参考项目少一档。现按参考项目做法直接列出真实档位；
    // 若音源脚本实际给不出该档 URL，下载完成后由 detectActualQuality
    // 按真实字节数校正标签与扩展名，不会再出现「标母带却是 128K」。
    for (const item of extra) {
      // 只补确实拿到真实大小的档位，不凭空造档
      if (!validSize(item.size)) continue
      add(String(item.type), item.size)
    }
  }

  // _qualitys 是 { key: { size } }，部分音源只在这里给大小
  const _qualitys = meta._qualitys ?? {}
  for (const key of Object.keys(_qualitys)) {
    add(key, _qualitys[key as keyof typeof _qualitys]?.size)
  }

  const rank = (q: LX.Quality) => {
    const i = QUALITY_RANK.indexOf(q)
    return i < 0 ? QUALITY_RANK.length + 1 : i
  }
  return [...map.entries()]
    .sort((a, b) => rank(b[0]) - rank(a[0])) // 从低到高：rank 越大音质越低
    .map(([quality, info]) => {
      const unknown = !LABELED_QUALITIES.includes(quality)
      return {
        quality,
        requestQuality: info.requestQuality,
        label: unknown ? qualityLabelKey('flac') : qualityLabelKey(quality),
        size: info.size,
        raw: String(info.requestQuality),
        unknown,
        sizeBytes: info.size ? parseSizeText(info.size) : null,
      }
    })
}

