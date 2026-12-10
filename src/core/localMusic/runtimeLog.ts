import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * 播放链路运行时记录：把「真正交给播放器的 URL」、播放器报过的错误
 * 放进诊断页。写入本地存储，这样即使播放过程中应用崩溃，重启后仍能看到
 * 崩溃前最后几步，便于定位偶发闪退。
 */
export interface RuntimeLogEntry {
  time: string
  text: string
}

const STORAGE_KEY = '@lxm_runtime_log_v1'
const MAX_ENTRIES = 10
let entries: RuntimeLogEntry[] = []
let loaded = false

const persist = () => {
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(entries)).catch(() => {})
}

/** 启动时载入上次会话留下的记录 */
export const initRuntimeLog = async() => {
  if (loaded) return
  loaded = true
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY)
    if (!raw) return
    const saved: unknown = JSON.parse(raw)
    if (Array.isArray(saved)) {
      entries = (saved as RuntimeLogEntry[])
        .filter(item => item && typeof item.text == 'string')
        .slice(-MAX_ENTRIES)
    }
  } catch {}
}

/** 保留最近 10 条，单条完整不截断（诊断页会按行宽自动换行显示） */
export const appendRuntimeLog = (text: string) => {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  entries.push({ time: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`, text })
  if (entries.length > MAX_ENTRIES) entries.shift()
  persist()
}

export const getRuntimeLogs = (): RuntimeLogEntry[] => entries.slice()
