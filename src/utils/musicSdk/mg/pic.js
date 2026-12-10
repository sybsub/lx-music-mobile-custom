import { httpFetch } from '../../request'
import getSongId from './songId'
import { getMusicInfo, formatMgPicUrl } from './musicInfo'

/**
 * 参考分支 lx-lxwalnut 的 mg/pic.js 走咪咕官方 getSongPic 接口拿大图。
 * 实测该接口现已改版（返回 SPA 页面），因此保留它作为兜底，并做三级取值：
 *   ① 歌曲数据自带的 img（SDK 解析时已补全域名，绝大多数情况走这里）；
 *   ② 官方 getSongPic 接口返回 JSON 时用 largePic / mediumPic / smallPic；
 *   ③ resourceinfo.do 的专辑图。
 * 关键：绝不把相对路径或空值交给图片组件，否则咪咕封面会全部加载失败。
 */
const getPicUrl = async(songId) => {
  const requestObj = httpFetch(`https://music.migu.cn/v3/api/music/audioPlayer/getSongPic?songId=${songId}`, {
    headers: {
      Referer: 'http://music.migu.cn/v3/music/player/audio?from=migu',
      Accept: 'application/json, text/plain, */*',
    },
  })
  const { body } = await requestObj.promise
  if (!body || typeof body != 'object' || body.returnCode !== '000000') throw new Error('getSongPic unavailable')
  const url = body.largePic || body.mediumPic || body.smallPic
  if (!url) throw new Error('getSongPic empty')
  return formatMgPicUrl(url)
}

export default {
  async getPic(songInfo) {
    const direct = formatMgPicUrl(songInfo.img)
    if (direct) return direct

    const songId = await getSongId(songInfo).catch(() => null)
    if (songId) {
      const url = await getPicUrl(songId).catch(() => null)
      if (url) return url
    }
    const info = await getMusicInfo(songInfo.songmid).catch(() => null)
    const url = formatMgPicUrl(info?.img)
    if (url) return url
    throw new Error('获取封面失败')
  },
}
