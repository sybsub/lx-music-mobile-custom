import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

import SubTitle from '../../components/SubTitle'
import CheckBox from '@/components/common/CheckBox'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { toast } from '@/utils/tools'
import { isLowApiDevice } from '@/config/constant'
import { DISPLAY_QUALITIES, isLosslessQuality, normalizeQuality, qualityLabelKey } from '@/core/music/quality'

/** 低版本车机的 Media3 播不了无损；在线播放可自动降到 320K */
const LOW_API = isLowApiDevice()

// 兼容旧版本设置值（flac24bit 等），归一到新档位后才能正确高亮
const useActive = (id: LX.Quality) => normalizeQuality(useSettingValue('player.playQuality')) == id

const Item = ({ id, name, limited }: {
  id: LX.Quality
  name: string
  limited: boolean
}) => {
  const t = useI18n()
  const isActive = useActive(id)
  return <CheckBox
    marginRight={8}
    check={isActive}
    label={name}
    onChange={() => {
      updateSetting({ 'player.playQuality': id })
      if (LOW_API && isLosslessQuality(id)) {
        toast(t(limited ? 'setting_play_quality_low_api_toast' : 'setting_play_quality_limit_off_warn'), 'long')
      }
    }}
    need />
}

export default memo(() => {
  const t = useI18n()
  const limitEnabled = useSettingValue('player.lowApiQualityLimit')

  const setLimit = (value: boolean) => {
    updateSetting({ 'player.lowApiQualityLimit': value })
    if (!value) toast(t('setting_play_quality_limit_off_warn'), 'long')
  }

  return (
    <SubTitle title={t('setting_play_play_quality')}>
      <View style={styles.list}>
        {
          LOW_API
            ? <CheckBox
                marginRight={8}
                check={limitEnabled}
                label={t('setting_play_quality_limit')}
                onChange={setLimit}
                need />
            : null
        }
        {
          // 完整 7 档：128K / 320K / FLAC / Hires / Atmos / Atmos+ / 臻品母带
          DISPLAY_QUALITIES.map(q => <Item name={t(qualityLabelKey(q))} id={q} limited={limitEnabled} key={q} />)
        }
        {
          LOW_API
            ? <Text style={styles.tip} size={12}>{t('setting_play_quality_limit_tip')}</Text>
            : null
        }
      </View>
    </SubTitle>
  )
})

const styles = StyleSheet.create({
  list: {
    flexDirection: 'column',
  },
  tip: {
    marginTop: 8,
    marginRight: 12,
  },
})
