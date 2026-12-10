import { Platform } from 'react-native'
import {
  getLocalAudioContentUri,
  getLocalStreamUrl,
  getStreamDiagnostics,
  probeLocalAudioContentUri,
} from '@/utils/localStream'
import { resolveLocalPlaybackUrl } from './playbackCache'
import { getRuntimeLogs, initRuntimeLog } from './runtimeLog'
import { getNativeAudioLog, hasNativeAudio, shouldUseCompatPlayback } from './nativePlayer'

/**
 * 本地播放诊断：把设备上每个环节的真实状态逐行返回。
 * 不做任何截断，长路径 / URL / 日志由 Text 自动换行完整显示；
 * 内容再长也在可滚动区域里，另可用「复制」按钮导出全文。
 */
export const runLocalPlaybackDiagnostics = async(filePath: string): Promise<string[]> => {
  await initRuntimeLog()
  const lines: string[] = []
  const compat = shouldUseCompatPlayback()
  lines.push(`系统: ${Platform.OS} / SDK ${Platform.Version}`)
  lines.push(`播放内核: ${compat ? '原生 MediaPlayer（API < 23）' : 'Media3（API >= 23）'}${hasNativeAudio() ? '' : '（原生模块未加载）'}`)
  lines.push(`文件: ${filePath}`)

  const isSaf = filePath.startsWith('content://')
  if (isSaf) {
    // SAF 授权路径不是文件系统路径，下面那些「按路径直读」检测天然不适用。
    lines.push('路径类型: SAF 授权目录 URI（由系统 DocumentsProvider 提供）')
    lines.push('isFile / FileInputStream / 自建 URI: 不适用（非文件路径）')
  } else {
    const info = await getStreamDiagnostics(filePath)
    if (!info) {
      lines.push('原生模块: 未加载或不支持')
    } else {
      lines.push('原生模块: 已加载')
      lines.push(`回环服务: ${info.serverAlive ? '运行中' : '未启动'}  ${info.host}:${info.port}`)
      lines.push(`isFile=${info.isFile}  length=${info.length}`)
      lines.push(info.canOpen
        ? `FileInputStream: 可读 ${info.readBytes} 字节 / ${info.readMs}ms`
        : `FileInputStream: 失败 ${info.openError ?? ''}`)
    }

    const contentUri = await getLocalAudioContentUri(filePath)
    lines.push(`自建 content URI: ${contentUri ?? '未生成（provider 不可用或文件不存在）'}`)
    if (contentUri) {
      const fdLength = await probeLocalAudioContentUri(contentUri)
      lines.push(fdLength == null
        ? 'ContentResolver FD: 打不开'
        : fdLength < 0
          ? 'ContentResolver FD: 能打开但读取失败（media3 会一直缓冲）'
          : `ContentResolver FD: 成功 len=${fdLength}`)
    }

    const streamUrl = await getLocalStreamUrl(filePath)
    lines.push(`回环 URL: ${streamUrl ?? '未生成（服务不可用或文件打不开）'}`)
    if (streamUrl) {
      try {
        const controller = new AbortController()
        const timer = setTimeout(() => { controller.abort() }, 5000)
        const response = await fetch(streamUrl, {
          headers: { Range: 'bytes=0-15' },
          signal: controller.signal,
        })
        clearTimeout(timer)
        lines.push(`回环 HTTP 自测: status=${response.status} len=${response.headers.get('content-length') ?? '-'}`)
      } catch (err: any) {
        lines.push(`回环 HTTP 自测失败: ${err?.message ?? String(err)}`)
      }
    }
  }

  const finalUrl = await resolveLocalPlaybackUrl(filePath)
  lines.push(`${compat ? '原播放器 URL（原生内核下仅供参考）' : '最终播放 URL'}: ${finalUrl ?? 'null'}`)
  lines.push(`会走联网兜底: ${finalUrl ? '否' : '是'}`)

  if (hasNativeAudio()) {
    lines.push(`原生内核日志: ${await getNativeAudioLog()}`)
  }
  const runtimeLogs = getRuntimeLogs()
  if (runtimeLogs.length) {
    lines.push('--- 最近播放记录（最近 10 条，含上次会话）---')
    for (const item of runtimeLogs) lines.push(`${item.time} ${item.text}`)
  } else {
    lines.push('--- 最近播放记录: 暂无（请点一次播放再回来查看）---')
  }
  return lines
}
