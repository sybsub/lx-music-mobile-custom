import { NativeModules, Platform } from 'react-native'

export interface StreamDiagnostics {
  sdk: number
  host: string
  port: number
  serverAlive: boolean
  moduleLoaded: boolean
  isFile: boolean
  length: number
  canOpen: boolean
  readBytes: number
  readMs: number
  openError?: string
}

interface LocalStreamNativeModule {
  getStreamUrl?: (path: string) => Promise<string>
  getContentUri?: (path: string) => Promise<string>
  probeContentUri?: (uri: string) => Promise<number>
  getDiagnostics?: (path: string) => Promise<StreamDiagnostics>
}

const localStreamModule = NativeModules.LocalStreamModule as LocalStreamNativeModule | undefined

/** 原生回环流服务是否可用（老包未包含该模块时自动降级） */
export const hasLocalStream = () =>
  Platform.OS == 'android' && typeof localStreamModule?.getStreamUrl == 'function'

/**
 * 把本地音频文件注册成 http://127.0.0.1:<port>/<token>。
 *
 * 原生端用 FileInputStream 顺序读 U 盘文件（扫描已证明可行），再以 HTTP 流
 * 交给播放器 —— 走的是在线播放同一套 DefaultHttpDataSource（车机上已验证可用）。
 * 零写入、不复制、不依赖 MediaStore / FileProvider / 系统文件管理器。
 */
export const getLocalStreamUrl = async(path: string): Promise<string | null> => {
  if (!hasLocalStream() || !path.startsWith('/')) return null
  try {
    const url = await localStreamModule!.getStreamUrl!(path)
    // 127.0.0.2 优先（绕开播放器的 isLocal 判定），127.0.0.1 为绑定失败时的回退
    return typeof url == 'string' && url.startsWith('http://127.0.0.') ? url : null
  } catch {
    return null
  }
}

/**
 * 本 App 自己提供的 content:// URI。手机上能播的正是这类 URI，
 * 车机没有系统 ExternalStorageProvider，所以用自建 provider 走同一条
 * ContentDataSource 分支，完全不经过网络栈（避开车机 HTTP 代理问题）。
 */
export const getLocalAudioContentUri = async(path: string): Promise<string | null> => {
  if (!hasLocalStream() || typeof localStreamModule?.getContentUri != 'function') return null
  if (!path.startsWith('/')) return null
  try {
    const uri = await localStreamModule.getContentUri(path)
    return typeof uri == 'string' && uri.startsWith('content://') ? uri : null
  } catch {
    return null
  }
}

/**
 * 确认 ContentResolver 能打开并读出数据。
 * 返回：null = 设备不支持该探测；-2 = 打开失败（文件已删除 / U 盘拔出 / 授权失效）；
 * -1 = 能拿到 FD 但读不出字节；>=0 = 正常（文件长度）。
 */
export const probeLocalAudioContentUri = async(uri: string): Promise<number | null> => {
  if (typeof localStreamModule?.probeContentUri != 'function') return null
  try {
    return await localStreamModule.probeContentUri(uri)
  } catch {
    return -2
  }
}

/** 读出设备侧真实状态，供「本地播放诊断」展示 */
export const getStreamDiagnostics = async(path: string): Promise<StreamDiagnostics | null> => {
  if (!hasLocalStream() || typeof localStreamModule?.getDiagnostics != 'function') return null
  try {
    return await localStreamModule.getDiagnostics(path)
  } catch {
    return null
  }
}
