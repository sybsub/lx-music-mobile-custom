import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { TouchableOpacity, View } from 'react-native'

import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import CheckBox from '@/components/common/CheckBox'
import Text from '@/components/common/Text'
import { useMyList } from '@/store/list/hook'
import { addListMusics } from '@/core/list'
import settingState from '@/store/setting/state'
import { useI18n } from '@/lang'
import { createStyle, toast } from '@/utils/tools'

/**
 * 批量添加选中歌曲到「任意单个或多个」我的列表。
 * 列表多时 ConfirmAlert 自带的 ScrollView 可上下滑动挑选。
 */
let musics: LX.Music.MusicInfo[] = []
let visible = false
let seq = 0
const listeners = new Set<() => void>()
const emit = () => { for (const listener of listeners) listener() }
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const getSnapshot = () => `${visible ? '1' : '0'}_${seq}`

export const showMusicMultiListAdd = (list: LX.Music.MusicInfo[]) => {
  if (!list.length) return
  musics = [...list]
  visible = true
  seq++
  emit()
}
const hide = () => {
  visible = false
  emit()
}

export default () => {
  const t = useI18n()
  const alertRef = useRef<ConfirmAlertType>(null)
  const key = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const allList = useMyList()
  const [checked, setChecked] = useState<string[]>([])

  useEffect(() => {
    if (!visible) return
    setChecked([])
    requestAnimationFrame(() => alertRef.current?.setVisible(true))
  }, [key])

  const toggle = (id: string) => {
    setChecked(prev => prev.includes(id) ? prev.filter(item => item != id) : [...prev, id])
  }
  const toggleAll = () => {
    setChecked(prev => prev.length == allList.length ? [] : allList.map(info => info.id))
  }

  const handleConfirm = () => {
    alertRef.current?.setVisible(false)
    const targets = [...checked]
    const songs = [...musics]
    hide()
    if (!targets.length) return
    void Promise.all(targets.map(async(id) =>
      addListMusics(id, [...songs], settingState.setting['list.addMusicLocationType']),
    ))
      .then(() => { toast(t('list_multi_add_success', { num: songs.length, lists: targets.length }), 'short') })
      .catch(() => { toast(t('list_multi_add_failed'), 'short') })
  }

  return (
    <ConfirmAlert
      ref={alertRef}
      title={t('list_multi_add_title')}
      confirmText={t('list_multi_add_confirm')}
      bgHide={false}
      disabledConfirm={!checked.length}
      onConfirm={handleConfirm}
      onHide={hide}>
      <View style={styles.content}>
        <Text size={11} style={styles.tip}>{t('list_multi_add_tip', { num: musics.length })}</Text>
        <TouchableOpacity style={styles.allBtn} onPress={toggleAll}>
          <Text size={12}>{checked.length == allList.length ? t('list_multi_add_unall') : t('list_multi_add_all')}</Text>
        </TouchableOpacity>
        {allList.map(info => (
          <CheckBox
            key={info.id}
            check={checked.includes(info.id)}
            label={info.name}
            onChange={() => { toggle(info.id) }} />
        ))}
      </View>
    </ConfirmAlert>
  )
}

const styles = createStyle({
  content: {
    flexDirection: 'column',
  },
  tip: {
    marginBottom: 4,
    flexWrap: 'wrap',
  },
  allBtn: {
    paddingTop: 6,
    paddingBottom: 6,
  },
})
