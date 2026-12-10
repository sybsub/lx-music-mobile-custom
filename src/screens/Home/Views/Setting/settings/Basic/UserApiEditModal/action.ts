import { destroyUserApi, importUserApi, removeUserApi } from '@/core/userApi'
import { updateSetting } from '@/core/common'
import settingState from '@/store/setting/state'
import { readDir, readFile, unlink } from '@/utils/fs'
import { log } from '@/utils/log'
import { toast } from '@/utils/tools'
import { state } from '@/store/userApi'
import { USER_API_MAX_COUNT } from '@/config/constant'

// 重新导出，保持导入页原有引用不变
export { USER_API_MAX_COUNT }

const importScript = async(script: string) => {
  if (script == null) throw new Error('Read file failed')
  await importUserApi(script)
}

export const handleImportScript = async(script: string) => {
  await importScript(script).then(() => {
    toast(global.i18n.t('user_api_import_success_tip'))
  }).catch((error: any) => {
    log.error(error.stack)
    toast(global.i18n.t('user_api_import_failed_tip', { message: error.message }), 'long')
  })
}

export const handleImportLocalFile = (path: string) => {
  void readFile(path).then(async script => {
    await handleImportScript(script)
  }).catch((error: any) => {
    toast(global.i18n.t('user_api_import_failed_tip', { message: error.message }), 'long')
  })
}

/**
 * 批量导入多个音源文件。
 * 串行处理，单个文件失败不会中断后续文件；结束后统一给出汇总提示。
 * @param paths 文件路径数组（系统选择器复制出来的临时文件，或内置浏览器选中的原始文件）
 * @param cleanup 是否在处理后删除文件（系统选择器的临时副本需要删，内置浏览器的原始文件不能删）
 */
export const handleImportLocalFiles = async(paths: string[], cleanup = true) => {
  const remain = Math.max(0, USER_API_MAX_COUNT - state.list.length)
  const targets = paths.slice(0, remain)
  let success = 0
  let failed = 0

  for (const path of targets) {
    try {
      const script = await readFile(path)
      await importScript(script)
      success++
    } catch (error: any) {
      failed++
      log.error('[batch import user api] ' + (error?.stack ?? String(error)))
    } finally {
      if (cleanup) void unlink(path).catch(() => {})
    }
  }

  if (paths.length > remain) {
    toast(global.i18n.t('user_api_import_multi_limit_tip', { num: paths.length - remain }), 'long')
  }
  if (!targets.length) {
    toast(global.i18n.t('user_api_import_multi_empty_tip'), 'long')
    return
  }
  toast(global.i18n.t('user_api_import_multi_result_tip', { success, failed }), 'long')
}

/** 目录递归扫描的边界，避免超大/异常目录卡死 */
const MAX_SCAN_DEPTH = 10
const MAX_SCAN_FILES = 200

/** 把若干脚本原文依次导入，串行执行，单个失败不影响后续 */
const importScripts = async(scripts: string[]) => {
  const remain = Math.max(0, USER_API_MAX_COUNT - state.list.length)
  const targets = scripts.slice(0, remain)
  let success = 0
  let failed = 0

  for (const script of targets) {
    if (!script?.trim()) {
      failed++
      continue
    }
    try {
      await importScript(script)
      success++
    } catch (error: any) {
      failed++
      log.error('[bulk import user api] ' + (error?.stack ?? String(error)))
    }
  }

  const skipped = Math.max(0, scripts.length - remain)
  if (skipped) toast(global.i18n.t('user_api_import_multi_limit_tip', { num: skipped }), 'long')
  if (!targets.length) {
    toast(global.i18n.t('user_api_import_multi_empty_tip'), 'long')
    return
  }
  toast(global.i18n.t('user_api_import_multi_result_tip', { success, failed }), 'long')
}

/** 本地文件夹导入：递归扫描所有子目录，自动导入全部 .js 音源 */
export const handleImportFolder = async(dir: string) => {
  const files: string[] = []
  const walk = async(current: string, depth: number): Promise<void> => {
    if (depth > MAX_SCAN_DEPTH || files.length >= MAX_SCAN_FILES) return
    let items
    try {
      items = await readDir(current)
    } catch {
      return
    }
    if (!Array.isArray(items)) return
    for (const item of items) {
      if (files.length >= MAX_SCAN_FILES) break
      if (item.isDirectory) await walk(item.path, depth + 1)
      else if (item.isFile && /\.js$/i.test(item.name)) files.push(item.path)
    }
  }

  try {
    await walk(dir, 0)
    const scripts: string[] = []
    for (const file of files) {
      try {
        scripts.push(await readFile(file))
      } catch { /* 单个文件读失败跳过 */ }
    }
    await importScripts(scripts)
  } catch (error: any) {
    log.error('[folder import user api] ' + (error?.stack ?? String(error)))
    toast(global.i18n.t('user_api_import_folder_failed_tip', { message: error?.message ?? String(error) }), 'long')
  }
}

/** 一键清除所有已导入音源 */
export const handleClearAllUserApis = async() => {
  const ids = state.list.map(item => item.id)
  // 提前存好数量：清除后 state.list 会被置空，且历史上底层 removeUserApi
  // 曾原地清空过传入数组，不能在 await 之后再读 ids.length
  const count = ids.length
  if (!count) {
    toast(global.i18n.t('user_api_clear_empty_tip'))
    return
  }
  try {
    // 传副本，避免底层任何写法改动影响调用方的计数
    await removeUserApi([...ids])
    // 当前选中的若是自定义源，清除后要退回内置源并停止脚本，避免残留失效的 id
    if (String(settingState.setting['common.apiSource'] ?? '').startsWith('user_api_')) {
      updateSetting({ 'common.apiSource': '' })
    }
    destroyUserApi()
    toast(global.i18n.t('user_api_clear_success_tip', { num: count }))
  } catch (error: any) {
    log.error('[clear user api] ' + (error?.stack ?? String(error)))
    toast(global.i18n.t('user_api_clear_failed_tip'), 'long')
  }
}
