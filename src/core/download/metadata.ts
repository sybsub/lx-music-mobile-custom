import { downloadFile, unlink, temporaryDirectoryPath } from '@/utils/fs'
import { getLyricInfo, getPicPath } from '@/core/music'
import { writeMetadata, writePic, writeLyric } from '@/utils/localMediaMetadata'

/**
 * 下载完成后把标签、封面、歌词嵌入音频文件。
 * 能力复用项目已有的 react-native-local-media-metadata（本地音乐扫描也用它读元数据）。
 * 任一项失败都不影响其它项与下载成功状态，状态由调用方记录到任务上。
 */

export type MetadataKey = 'tags' | 'cover' | 'lyric'
export type MetadataState = 'success' | 'fail' | 'skip'
export type MetadataStatus = Record<MetadataKey, MetadataState>

export const emptyMetadataStatus = (): MetadataStatus => ({ tags: 'skip', cover: 'skip', lyric: 'skip' })

const timeTagRegex = /\[(\d{2}:\d{2}\.\d{2,3})\]/g

const parseLrcToMap = (text: string | null | undefined): Map<string, string[]> => {
  const map = new Map<string, string[]>()
  if (!text) return map
  for (const line of text.split(/\r\n|\n|\r/)) {
    const tags = line.match(timeTagRegex)
    if (!tags) continue
    const value = line.replace(timeTagRegex, '').trim()
    if (!value) continue
    for (const tag of tags) {
      const list = map.get(tag) ?? []
      list.push(value)
      map.set(tag, list)
    }
  }
  return map
}

/** 把翻译 / 罗马音按时间轴合并进主歌词，保留头部 [ti:] 等标签 */
const mergeLyrics = (lrc: string, tlyric?: string | null, rlyric?: string | null): string => {
  if (!lrc) return ''
  if (!tlyric && !rlyric) return lrc
  const main = parseLrcToMap(lrc)
  const trans = parseLrcToMap(tlyric)
  const roma = parseLrcToMap(rlyric)
  const lines: string[] = []
  const headers = lrc.split(/\r\n|\n|\r/).filter(line => !timeTagRegex.test(line) && line.trim().startsWith('['))
  if (headers.length) lines.push(...headers, '')
  for (const tag of [...main.keys()].sort()) {
    for (const text of main.get(tag) ?? []) lines.push(`${tag}${text}`)
    for (const text of trans.get(tag) ?? []) lines.push(`${tag}${text}`)
    for (const text of roma.get(tag) ?? []) lines.push(`${tag}${text}`)
  }
  return lines.join('\n')
}

const extFromUrl = (url: string): string => {
  const matched = /\.([0-9a-z]+)(?=[?#]|$)/i.exec(url)
  return matched ? matched[1].toLowerCase() : 'jpg'
}

/** 依次尝试三项，逐项返回状态；单步失败不抛出、不阻断后续 */
export const embedDownloadMetadata = async(
  filePath: string,
  musicInfo: LX.Music.MusicInfoOnline,
  onProgress?: (status: MetadataStatus) => void,
): Promise<MetadataStatus> => {
  const status = emptyMetadataStatus()
  const report = (key: MetadataKey, value: MetadataState) => {
    status[key] = value
    onProgress?.({ ...status })
  }

  // 1) 标签：歌名 / 歌手 / 专辑
  try {
    await writeMetadata(filePath, {
      name: musicInfo.name,
      singer: musicInfo.singer,
      albumName: musicInfo.meta.albumName ?? '',
    }, true)
    report('tags', 'success')
  } catch {
    report('tags', 'fail')
  }

  // 2) 封面：先把图片下载到缓存目录，写入后再删临时文件
  let picPath = ''
  try {
    const picUrl = await getPicPath({ musicInfo, isRefresh: false })
    if (!picUrl) throw new Error('empty pic url')
    picPath = `${temporaryDirectoryPath}/lxm_download_cover_${Date.now()}.${extFromUrl(picUrl)}`
    const job = downloadFile(picUrl, picPath)
    const result = await job.promise
    if (result.statusCode != 200) throw new Error(`HTTP ${result.statusCode}`)
    await writePic(filePath, picPath)
    report('cover', 'success')
  } catch {
    report('cover', 'fail')
  } finally {
    if (picPath) await unlink(picPath).catch(() => {})
  }

  // 3) 歌词：内嵌到音频标签（不额外生成同名 .lrc 文件）
  try {
    const info = await getLyricInfo({ musicInfo, isRefresh: false })
    const lyric = mergeLyrics(info.lyric, info.tlyric, info.rlyric)
    if (!lyric.trim()) {
      report('lyric', 'skip')
    } else {
      await writeLyric(filePath, lyric)
      report('lyric', 'success')
    }
  } catch {
    report('lyric', 'fail')
  }

  return status
}
