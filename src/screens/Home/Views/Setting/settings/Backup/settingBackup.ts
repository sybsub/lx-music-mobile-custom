import { setFontSize, setLanguage, updateSetting } from '@/core/common'
import { setUserApiList } from '@/core/userApi'
import { storageDataPrefix, USER_API_MAX_COUNT } from '@/config/constant'
import { getData } from '@/plugins/storage'
import { log } from '@/utils/log'
import settingState from '@/store/setting/state'
import { addUserApi, getUserApiList, getUserApiScript } from '@/utils/data'
import { handleReadFile, handleSaveFile } from '@/utils/tools'
import { getAllLists, importNewListData } from './actions'
import { isCustomThemeId } from '@/core/customTheme'

/**
 * 设置备份白名单：只覆盖设置页「基本设置 → 列表设置」这 5 个分组
 * （basic / player / lyric_desktop / search / list）里有 UI 的项。
 * 其余字段（sync.*、download.*、playDetail.*、theme.lightId/darkId、version、
 * 列表数据、歌词缓存、播放信息、同步密钥等）一律不写入备份文件。
 */
const SETTING_BACKUP_KEYS: Array<keyof LX.AppSetting> = [
  // basic
  'player.startupAutoPlay',
  'player.startupPushPlayDetailScreen',
  'common.showBackBtn',
  'common.showExitBtn',
  'common.autoHidePlayBar',
  'common.homePageScroll',
  'common.allowProgressBarSeek',
  'common.useSystemFileSelector',
  'common.alwaysKeepStatusbarHeight',
  'common.isAutoTheme',
  'common.langId',
  'common.shareType',
  'common.apiSource',
  'common.sourceNameType',
  'common.drawerLayoutPosition',
  'theme.id',
  'theme.hideBgDark',
  'theme.dynamicBg',
  'theme.fontShadow',
  'theme.unifyPlayerBar',
  // player
  'player.isSavePlayTime',
  'player.isAutoCleanPlayedList',
  'player.isHandleAudioFocus',
  'player.isEnableAudioOffload',
  'player.isShowBluetoothLyric',
  'player.isShowBluetoothFullLyric',
  'player.isShowNotificationImage',
  'player.isShowLyricTranslation',
  'player.isShowLyricRoma',
  'player.isS2t',
  'player.cacheSize',
  // 音质与播放内核都不跟随备份：手机上的无损档导入到低版本车机后，
  // Media3 无法解码 FLAC/WAV，会直接导致在线歌曲播放失败。
  // 这两个键由设备本地设置决定，导出时也一并忽略。
  // compat.flatCoverCell / compat.resizeCover 同样按首次安装时的设备 API 决定默认值，
  // 属于设备绑定开关，也不写入备份，避免从手机导入到车机后覆盖车机的兼容配置。
  // lyric_desktop
  'desktopLyric.enable',
  'desktopLyric.isLock',
  'desktopLyric.showToggleAnima',
  'desktopLyric.isSingleLine',
  'desktopLyric.width',
  'desktopLyric.maxLineNum',
  'desktopLyric.style.fontSize',
  'desktopLyric.style.opacity',
  'desktopLyric.style.lyricPlayedColor',
  'desktopLyric.style.lyricShadowColor',
  'desktopLyric.textPosition.x',
  'desktopLyric.textPosition.y',
  // search
  'search.isShowHotSearch',
  'search.isShowHistorySearch',
  // list
  'list.isClickPlayList',
  'list.isShowAlbumName',
  'list.isShowInterval',
  'list.addMusicLocationType',
]

export const SETTING_BACKUP_TYPE = 'lxm_setting_v1'
const BACKUP_FILE_NAME = 'lx_setting.lxmc'

interface SettingBackup {
  type: typeof SETTING_BACKUP_TYPE
  version: 1
  /** 仅白名单字段 */
  settings: Partial<LX.AppSetting>
  /** 字号单独存在 @font_size，不在 @setting_v1 里 */
  fontSize: number | null
  /** 自定义源：元信息 + 脚本原文 */
  userApis: Array<LX.UserApi.UserApiInfo & { script: string }>
  /** 我的列表数据：所有列表、歌单以及列表里的歌曲 */
  lists?: Array<LX.List.MyDefaultListInfoFull | LX.List.MyLoveListInfoFull | LX.List.UserListInfoFull>
}

/** 兼容 PC v1.14.0 导出数据被序列化两次的情况 */
const parseBackup = (raw: unknown): SettingBackup | null => {
  let data = raw
  if (typeof data == 'string') {
    try {
      data = JSON.parse(data)
    } catch {
      return null
    }
  }
  if (!data || typeof data != 'object') return null
  return data as SettingBackup
}

/** 导出设置备份到指定目录：单个 JSON，低内存占用，老设备也能安全读写 */
export const exportSettingBackup = async(dir: string): Promise<void> => {
  const settings: Record<string, unknown> = {}
  for (const key of SETTING_BACKUP_KEYS) settings[key] = settingState.setting[key]

  const userApis: SettingBackup['userApis'] = []
  for (const api of await getUserApiList()) {
    const script = await getUserApiScript(api.id)
    if (script) userApis.push({ ...api, script })
  }

  const fontSize = await getData<number>(storageDataPrefix.fontSize).catch(() => null)

  const backup: SettingBackup = {
    type: SETTING_BACKUP_TYPE,
    version: 1,
    settings: settings as Partial<LX.AppSetting>,
    fontSize: fontSize ?? null,
    userApis,
    lists: JSON.parse(JSON.stringify(await getAllLists())),
  }

  await handleSaveFile(`${dir}/${BACKUP_FILE_NAME}`, backup)
}

/** 导入设置备份：只合并白名单字段，未知字段一律忽略 */
export const importSettingBackup = async(path: string): Promise<void> => {
  const data = parseBackup(await handleReadFile<SettingBackup>(path))
  if (data?.type != SETTING_BACKUP_TYPE || !data.settings || typeof data.settings != 'object') {
    throw new Error('INVALID_SETTING_BACKUP')
  }
  await applyBackupData(data)
}

const applyBackupData = async(data: SettingBackup): Promise<void> => {
  const source = data.settings as Record<string, unknown>
  const patch: Record<string, unknown> = {}
  for (const key of SETTING_BACKUP_KEYS) {
    if (Object.prototype.hasOwnProperty.call(source, key)) patch[key] = source[key]
  }

  // 自定义主题整体不参与备份：图片已按导出设备的屏幕压缩，迁移过来既不清晰
  // 也会指向本机不存在的图片。这里挡掉备份里的自定义主题 id，保留本机当前主题。
  if (typeof patch['theme.id'] == 'string' && isCustomThemeId(patch['theme.id'])) {
    delete patch['theme.id']
  }

  // 自定义源：按 名称+版本 去重，导入后把旧的源 id 映射到新 id
  const idMap = new Map<string, string>()
  if (Array.isArray(data.userApis) && data.userApis.length) {
    const existing = await getUserApiList()
    let added = 0
    for (const api of data.userApis) {
      if (!api || typeof api.script != 'string' || !api.script) continue
      const duplicate = existing.find(item => item.name == api.name && item.version == api.version)
      if (duplicate) {
        idMap.set(api.id, duplicate.id)
        continue
      }
      if (existing.length + added >= USER_API_MAX_COUNT) break
      try {
        const info = await addUserApi(api.script)
        idMap.set(api.id, info.id)
        added++
      } catch { /* 跳过格式不合法的脚本 */ }
    }
    if (added) setUserApiList(await getUserApiList())
  }

  const apiSource = patch['common.apiSource']
  if (typeof apiSource == 'string' && apiSource.startsWith('user_api_')) {
    patch['common.apiSource'] = idMap.get(apiSource) ?? ''
  }

  // 语言要触发 applyLanguage，单独走 setLanguage
  const langId = patch['common.langId']
  delete patch['common.langId']
  updateSetting(patch as Partial<LX.AppSetting>)
  if (langId) setLanguage(langId as Parameters<typeof setLanguage>[0])
  if (typeof data.fontSize == 'number' && data.fontSize > 0) setFontSize(data.fontSize)

  // 我的列表数据：按 id 合并，不删除本地已有列表，也不影响原有的列表导入导出
  if (Array.isArray(data.lists) && data.lists.length) {
    try {
      await importNewListData(data.lists)
    } catch (err) {
      log.warn('[settingBackup] import lists failed: ' + String(err))
    }
  }
}
