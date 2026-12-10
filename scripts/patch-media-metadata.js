/**
 * 定制分支补丁：react-native-local-media-metadata
 *
 * 问题：MediaFile.createFileFromDocumentFile() 里用
 *   ParcelFileDescriptor parcelFileDescriptor = ...
 * 声明了一个与成员变量同名的局部变量，遮蔽了 this.parcelFileDescriptor。
 * 于是 closeFile() 里的成员变量永远是 null，SAF/U 盘路径每读一次元数据
 * 就泄漏一个文件描述符（某些情况下还会把整首歌复制进应用缓存）。
 *
 * 表现：扫描 U 盘后拔盘、第一次播放在线找歌时文件描述符耗尽导致闪退；
 * 重启进程后 FD 全部释放，同样的操作就正常，重新扫描又复现。
 *
 * 修法：改为给成员变量赋值，让 closeFile() 能正常关闭。
 * 幂等：带 LXM-FD-FIX 标记；只改 node_modules，不动仓库源码。
 */
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const target = path.join(root, 'node_modules', 'react-native-local-media-metadata', 'android', 'src', 'main', 'java', 'com', 'localmediametadata', 'MediaFile.java')
const MARKER = 'LXM-FD-FIX'

const OLD = '      ParcelFileDescriptor parcelFileDescriptor = context.getContentResolver().openFileDescriptor(dFile.getUri(), isWrite ? "rw" : "r");'
const NEW = [
  `      // ${MARKER}: 同名局部变量会遮蔽成员变量，导致 closeFile() 拿不到 FD，`,
  '      // 扫描每首 SAF 歌曲都泄漏一个文件描述符。这里改为赋值给成员变量。',
  '      parcelFileDescriptor = context.getContentResolver().openFileDescriptor(dFile.getUri(), isWrite ? "rw" : "r");',
].join('\n')

const warn = (msg) => console.warn(`[patch-media-metadata] ${msg}`)
const log = (msg) => console.log(`[patch-media-metadata] ${msg}`)

const main = () => {
  if (!fs.existsSync(target)) {
    warn('MediaFile.java not found, patch skipped.')
    return
  }
  let src = fs.readFileSync(target, 'utf8')
  if (src.includes(MARKER)) {
    log('already patched')
    return
  }
  const crlf = src.includes('\r\n')
  const normalize = (s) => s.replace(/\r\n/g, '\n')
  if (!normalize(src).includes(OLD)) {
    warn('target code not found, patch skipped (upstream may have changed).')
    return
  }
  const oldStr = crlf ? OLD.replace(/\n/g, '\r\n') : OLD
  const newStr = crlf ? NEW.replace(/\n/g, '\r\n') : NEW
  src = src.replace(oldStr, newStr)
  fs.writeFileSync(target, src, 'utf8')
  log('MediaFile.java: fixed ParcelFileDescriptor leak for SAF/U-disk metadata reads')
}

main()
