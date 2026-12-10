import { memo } from 'react'
import { View } from 'react-native'

import CheckBox from '@/components/common/CheckBox'
import Text from '@/components/common/Text'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'

export default memo(() => {
  const t = useI18n()
  const checked = useSettingValue('theme.unifyPlayerBar')
  return (
    <View style={styles.content}>
      <CheckBox
        check={checked}
        label={t('setting_basic_theme_unify_player_bar')}
        onChange={(value: boolean) => { updateSetting({ 'theme.unifyPlayerBar': value }) }} />
      <Text style={styles.tip} size={11}>{t('setting_basic_theme_unify_player_bar_tip')}</Text>
    </View>
  )
})

const styles = createStyle({
  content: {
    paddingLeft: 25,
    marginTop: 5,
    marginRight: 12,
  },
  tip: {
    marginTop: 4,
  },
})
