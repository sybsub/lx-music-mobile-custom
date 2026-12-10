import { getData, saveData } from '@/plugins/storage'
import { log } from '@/utils/log'

/** 被用户从「可用存储路径」里手动删掉的候选路径，独立前缀避免与上游数据冲突 */
const HIDDEN_PATHS_KEY = '@local_music_hidden_paths_v1'

let hiddenPaths: string[] = []
let loaded = false

const persist = () => {
  void saveData(HIDDEN_PATHS_KEY, hiddenPaths).catch((err: any) => {
    log.warn('[hiddenPaths] save failed: ' + (err?.message ?? String(err)))
  })
}

export const loadHiddenPaths = async(): Promise<string[]> => {
  if (loaded) return hiddenPaths
  loaded = true
  try {
    const data = await getData<string[]>(HIDDEN_PATHS_KEY)
    if (Array.isArray(data)) hiddenPaths = data.filter(item => typeof item == 'string')
  } catch (err: any) {
    log.warn('[hiddenPaths] load failed: ' + (err?.message ?? String(err)))
  }
  return hiddenPaths
}

export const getHiddenPaths = () => hiddenPaths

export const hideCandidatePath = (path: string) => {
  if (!path || hiddenPaths.includes(path)) return
  hiddenPaths = [...hiddenPaths, path]
  persist()
}

export const restoreHiddenPaths = () => {
  if (!hiddenPaths.length) return
  hiddenPaths = []
  persist()
}
