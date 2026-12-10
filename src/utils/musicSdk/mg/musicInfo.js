import { sizeFormate, formatPlayTime } from '../../index'
import { createHttpFetch } from './utils'
import { formatSingerName } from '../utils'

/**
 * 咪咕接口不同版本返回的音质大小字段名不一样：
 * 新版 newRateFormats / audioFormats 用 asize、isize，旧版用 size、androidSize。
 * 参考分支 lx-lxwalnut 的取值为 `asize ?? isize ?? size ?? androidSize ?? 0`；
 * 这里只在拿到正数时才格式化，避免 sizeFormate(undefined) 产生无意义的 '0 B'
 * （上层会把 '0 B' 当成有效大小显示，也会让降级校正失效）。
 */
export const formatRateSize = (type) => {
  // 实测咪咕搜索 / resourceinfo 接口返回的是字符串（如 '4886154'），
  // 必须先转成数字，否则按 typeof == 'number' 判断会全部漏掉，界面就没有大小。
  const raw = type.asize ?? type.isize ?? type.size ?? type.androidSize
  const value = typeof raw == 'number' ? raw : Number(raw)
  return Number.isFinite(value) && value > 0 ? sizeFormate(value) : null
}

/**
 * 咪咕返回的封面常是 `//d.musicapp.migu.cn/...` 或 `/prod/...` 这类相对路径，
 * 直接交给图片组件会加载失败。参考分支用 `http://d.musicapp.migu.cn` 补前缀。
 */
export const formatMgPicUrl = (url) => {
  if (!url || typeof url != 'string') return null
  if (/^https?:\/\//i.test(url)) return url
  if (url.startsWith('//')) return 'http:' + url
  return 'http://d.musicapp.migu.cn' + (url.startsWith('/') ? url : '/' + url)
}

const createGetMusicInfosTask = (ids) => {
  let list = ids
  let tasks = []
  while (list.length) {
    tasks.push(list.slice(0, 100))
    if (list.length < 100) break
    list = list.slice(100)
  }
  let url = 'https://c.musicapp.migu.cn/MIGUM2.0/v1.0/content/resourceinfo.do?resourceType=2'
  return Promise.all(tasks.map(task => createHttpFetch(url, {
    method: 'POST',
    form: {
      resourceId: task.join('|'),
    },
  }).then(data => data.resource)))
}

export const filterMusicInfoList = (rawList) => {
  // console.log(rawList)
  let ids = new Set()
  const list = []
  rawList.forEach(item => {
    if (!item.songId || ids.has(item.songId)) return
    ids.add(item.songId)
    const types = []
    const _types = {}
    item.newRateFormats?.forEach(type => {
      let size
      switch (type.formatType) {
        case 'PQ':
          size = formatRateSize(type)
          types.push({ type: '128k', size })
          _types['128k'] = {
            size,
          }
          break
        case 'HQ':
          size = formatRateSize(type)
          types.push({ type: '320k', size })
          _types['320k'] = {
            size,
          }
          break
        case 'SQ':
          size = formatRateSize(type)
          types.push({ type: 'flac', size })
          _types.flac = {
            size,
          }
          break
        case 'ZQ':
        case 'ZQ24':
          size = formatRateSize(type)
          types.push({ type: 'hires', size })
          _types.hires = {
            size,
          }
          break
      }
    })

    const intervalTest = /(\d\d:\d\d)$/.test(item.length)

    list.push({
      singer: formatSingerName(item.artists, 'name'),
      name: item.songName,
      albumName: item.album,
      albumId: item.albumId,
      songmid: item.songId,
      copyrightId: item.copyrightId,
      source: 'mg',
      interval: intervalTest ? RegExp.$1 : null,
      img: formatMgPicUrl(item.albumImgs?.length ? item.albumImgs[0].img : null),
      lrc: null,
      lrcUrl: item.lrcUrl,
      mrcUrl: item.mrcUrl,
      trcUrl: item.trcUrl,
      otherSource: null,
      types,
      _types,
      typeUrl: {},
    })
  })
  return list
}

export const filterMusicInfoListV5 = (rawList) => {
  // console.log(rawList)
  let ids = new Set()
  const list = []
  rawList.forEach(item => {
    if (!item.songId || ids.has(item.songId)) return
    ids.add(item.songId)
    const types = []
    const _types = {}
    item.audioFormats?.forEach(type => {
      let size
      switch (type.formatType) {
        case 'PQ':
          size = formatRateSize(type)
          types.push({ type: '128k', size })
          _types['128k'] = {
            size,
          }
          break
        case 'HQ':
          size = formatRateSize(type)
          types.push({ type: '320k', size })
          _types['320k'] = {
            size,
          }
          break
        case 'SQ':
          size = formatRateSize(type)
          types.push({ type: 'flac', size })
          _types.flac = {
            size,
          }
          break
        case 'ZQ':
        case 'ZQ24':
          size = formatRateSize(type)
          types.push({ type: 'hires', size })
          _types.hires = {
            size,
          }
          break
      }
    })

    list.push({
      singer: formatSingerName(item.singerList, 'name'),
      name: item.songName,
      albumName: item.album,
      albumId: item.albumId,
      songmid: item.songId,
      copyrightId: item.copyrightId,
      source: 'mg',
      interval: formatPlayTime(item.duration),
      img: formatMgPicUrl(item.img3 || item.img2 || item.img1 || null),
      lrc: null,
      lrcUrl: item.lrcUrl,
      mrcUrl: item.mrcUrl,
      trcUrl: item.trcUrl,
      otherSource: null,
      types,
      _types,
      typeUrl: {},
    })
  })
  return list
}


export const getMusicInfo = async(copyrightId) => {
  return getMusicInfos([copyrightId]).then(data => data[0])
}

export const getMusicInfos = async(copyrightIds) => {
  return filterMusicInfoList(await Promise.all(createGetMusicInfosTask(copyrightIds)).then(data => data.flat()))
}
