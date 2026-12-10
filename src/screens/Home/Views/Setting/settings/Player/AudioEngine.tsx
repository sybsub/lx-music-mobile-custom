import { memo } from 'react'
import { StyleSheet, View } from 'react-native'
import TrackPlayer from 'react-native-track-player'

import SubTitle from '../../components/SubTitle'
import CheckBox from '@/components/common/CheckBox'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { toast } from '@/utils/tools'
import { isLowApiDevice } from '@/config/constant'
import { hasNativeAudio, nativeStop } from '@/core/localMusic/nativePlayer'

/** 只在低版本车机上出现：高版本一律 Media3，不提供切换 */
const LOW_API = isLowApiDevice()

/** 切换内核前先停掉 Media3 侧，避免两套播放器同时出声 */
const pauseMedia3 = async() => {
  try {
    await TrackPlayer.pause()
  } catch { /* 播放器未初始化时忽略 */ }
}

export default memo(() => {
  const t = useI18n()
  const engine = useSettingValue('player.audioEngine')
  if (!LOW_API || !hasNativeAudio()) return null

  const change = (value: LX.AudioEngine) => {
    if (engine == value) return
    // 两套播放器不能同时出声：切换前把当前播放都停掉，重新点播即按新内核走
    void pauseMedia3()
    nativeStop()
    updateSetting({ 'player.audioEngine': value })
    toast(t('setting_play_audio_engine_changed'))
  }

  return (
    <SubTitle title={t('setting_play_audio_engine')}>
      <View style={styles.list}>
        <CheckBox
          marginRight={8}
          check={engine != 'media3'}
          label={t('setting_play_audio_engine_native')}
          onChange={() => { change('native') }}
          need />
        <CheckBox
          marginRight={8}
          check={engine == 'media3'}
          label={t('setting_play_audio_engine_media3')}
          onChange={() => { change('media3') }}
          need />
        <Text style={styles.tip} size={12}>{t('setting_play_audio_engine_tip')}</Text>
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
