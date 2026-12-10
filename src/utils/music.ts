import { existsFile } from './fs'


/**
 * 把绝对路径转成规范的 file:// URI。
 *
 * 逐段 encodeURIComponent 是必要的：播放器的原生层用 Uri.parse(url) 解析，
 * 直接丢一个不带 scheme 的裸路径时，文件名里的空格、中文、#、? 等字符会被
 * 当成 fragment / query 截断或解析不一致，在部分车机（尤其 Android 5.x 的
 * USB OTG 挂载）上表现为「扫描得到歌曲但点播放没反应」。
 * Android 侧 Uri.getPath() 会自动解码，拿到的仍是原始文件路径。
 */
export const toFileUri = (path: string): string =>
  `file://${path.split('/').map(encodeURIComponent).join('/')}`

export const getLocalFilePath = async(musicInfo: LX.Music.MusicInfoLocal): Promise<string> => {
  const path = musicInfo.meta.filePath
  if (!path) return ''
  // content:// 由原生 ContentDataSource 读取，原样返回
  if (path.startsWith('content://') || path.startsWith('file://')) return path

  let exists = false
  try {
    exists = await existsFile(path)
  } catch {
    // 部分低版本设备对 U 盘挂载点的 stat 会抛异常，下面统一按「读不到」处理
  }
  if (exists) return toFileUri(path)

  // 直接从应用外 intent 调用打开的文件，ogg等类型无法判断文件是否存在，但这类文件路径为纯数字
  return /\/\d+$/.test(path) ? toFileUri(path) : ''
}
