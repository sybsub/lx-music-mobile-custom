import { memo, useMemo } from 'react'
import { View } from 'react-native'

import CheckBox from '@/components/common/CheckBox'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { createStyle } from '@/utils/tools'
import { isStatusBarCompatAvailable } from '@/utils/nativeModules/statusBarCompat'

const LIST = [
  { mode: 'auto', name: 'setting_theme_statusbar_auto' },
  { mode: 'darkIcons', name: 'setting_theme_statusbar_dark_icons1' },
  { mode: 'darkIcons2', name: 'setting_theme_statusbar_dark_icons2' },
  { mode: 'darkBg', name: 'setting_theme_statusbar_dark_bg' },
] as const

type Mode = LX.AppSetting['common.statusBarCompat']

const Item = ({ mode, label }: { mode: Mode, label: string }) => {
  const current = useSettingValue('common.statusBarCompat')
  return <CheckBox marginRight={8} check={current == mode} label={label} onChange={() => { updateSetting({ 'common.statusBarCompat': mode }) }} need />
}

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const list = useMemo(() => LIST.map(item => ({ mode: item.mode, name: t(item.name) })), [t])

  // 仅 Android 6.0 以下显示；6.0+ 及非 Android 一律走 RN 原始处理
  if (!isStatusBarCompatAvailable()) return null

  return (
    <View style={styles.content}>
      <Text size={13} color={theme['c-font-label']}>{t('setting_theme_statusbar_title')}</Text>
      <View style={styles.list}>
        {list.map(({ mode, name }) => <Item key={mode} mode={mode} label={name} />)}
      </View>
      <Text size={11} color={theme['c-font-label']}>{t('setting_theme_statusbar_tip')}</Text>
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 12,
    marginRight: 12,
  },
  list: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 5,
    marginBottom: 4,
  },
})
