import themeActions from '@/store/theme/action'
import { getTheme } from '@/theme/themes'
import { updateSetting } from './common'
import themeState from '@/store/theme/state'
import settingState from '@/store/setting/state'
import { isLowApiDevice } from '@/config/constant'

export const setShouldUseDarkColors = (shouldUseDarkColors: boolean) => {
  themeActions.setShouldUseDarkColors(shouldUseDarkColors)
}

/**
 * 应用主题。所有运行时切主题入口（点卡片、编辑器保存、自动主题、纯色开关）
 * 都经由此处。
 * force=true 仅供冷启动初始化：低版本车机 + 开关开启时，运行时的主题切换
 * 不广播 themeUpdated，避免全树重建导致老 GPU 纹理层累积。选择只写入设置，
 * 重启后由冷启动的 force 调用真正生效。
 */
export const applyTheme = (theme: LX.Theme, force = false) => {
  if (!force && isLowApiDevice() && settingState.setting['theme.lowApiDeferThemeApply']) return
  themeActions.setTheme(theme)
}

export const setTheme = (id: string) => {
  updateSetting({ 'theme.id': id })
  void getTheme().then(theme => {
    if (theme.id == themeState.theme.id) return
    applyTheme(theme)
  })
}
