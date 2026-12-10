import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { View } from 'react-native'

import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Text from '@/components/common/Text'
import CheckBox from '@/components/common/CheckBox'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { getData, saveData } from '@/plugins/storage'
import {
  DISPLAY_QUALITIES,
  QUALITY_RANK,
  getAvailableQualities,
  qualityLabelKey,
  resolveRequestQuality,
  type QualityOption,
} from '@/core/music/quality'
import { LAST_QUALITY_KEY } from '@/components/MusicDownloadModal'
import { addDownloadTasks, type BatchDownloadItem } from '@/core/download'

/**
 * 批量下载：在线列表多选后统一选一次音质，再按每首歌「实际可用档位」自动落到
 * 不高于所选档的最高档位。列表数据来自歌曲自带的 qualitys（真实档位 + 真实大小），
 * 不额外联网、不编造大小；下载完成后仍由下载核心按实际字节数校正音质标签。
 */
let current: LX.Music.MusicInfoOnline[] = []
let visible = false
let batchId = 0
const listeners = new Set<() => void>()
const emit = () => { for (const listener of listeners) listener() }
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const getSnapshot = () => `${visible ? '1' : '0'}_${batchId}`

export const showMusicBatchDownload = (list: LX.Music.MusicInfoOnline[]) => {
  if (!list.length) return
  current = list
  visible = true
  batchId++
  emit()
}

const hide = () => {
  visible = false
  current = []
  emit()
}

/** QUALITY_RANK 从高到低，index 越小音质越高 */
const rankOf = (quality: LX.Quality): number => {
  const index = QUALITY_RANK.indexOf(quality)
  return index < 0 ? QUALITY_RANK.length : index
}

/** 从低到高排列的真实档位里，挑「不高于所选档」的最高一档 */
const pickQuality = (options: QualityOption[], target: LX.Quality): QualityOption | null => {
  if (!options.length) return null
  const usable = options.filter(option => rankOf(option.quality) >= rankOf(target))
  return usable.length ? usable[usable.length - 1] : options[0]
}

export default () => {
  const t = useI18n()
  const alertRef = useRef<ConfirmAlertType>(null)
  const [selected, setSelected] = useState<LX.Quality>('128k')
  const key = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const list = current
  const active = visible

  // 每首歌的可用档位只随批次变化算一次，切换音质时不重复解析
  const songOptions = useMemo(
    () => list.map(musicInfo => ({ musicInfo, options: getAvailableQualities(musicInfo) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  )

  useEffect(() => {
    if (!active) return
    let mounted = true
    void getData<LX.Quality>(LAST_QUALITY_KEY).then(last => {
      if (mounted && last && (DISPLAY_QUALITIES as readonly string[]).includes(last)) setSelected(last)
    })
    requestAnimationFrame(() => alertRef.current?.setVisible(true))
    return () => { mounted = false }
  }, [active, key])

  const items = useMemo<BatchDownloadItem[]>(() => songOptions.map(({ musicInfo, options }) => {
    const option = pickQuality(options, selected)
    // 音源完全没给档位信息时按所选档位尝试，下载核心会在完成后校正实际音质
    if (!option) {
      return {
        musicInfo,
        quality: selected,
        requestQuality: resolveRequestQuality(musicInfo, selected),
        expectedSize: null,
      }
    }
    return {
      musicInfo,
      quality: option.quality,
      requestQuality: option.requestQuality,
      expectedSize: option.sizeBytes,
    }
  }), [songOptions, selected])

  const summary = useMemo(() => {
    const counts = new Map<LX.Quality, number>()
    for (const item of items) counts.set(item.quality, (counts.get(item.quality) ?? 0) + 1)
    return [...counts.entries()]
      .sort((a, b) => rankOf(b[0]) - rankOf(a[0]))
      .map(([quality, num]) => `${t(qualityLabelKey(quality))} ×${num}`)
      .join('   ')
  }, [items, t])

  const handleConfirm = () => {
    alertRef.current?.setVisible(false)
    addDownloadTasks(items)
    void saveData(LAST_QUALITY_KEY, selected)
    hide()
  }

  return (
    <ConfirmAlert
      ref={alertRef}
      title={t('download_batch_title', { num: list.length })}
      confirmText={t('download_quality_confirm')}
      bgHide={false}
      onConfirm={handleConfirm}
      onHide={hide}>
      <View style={styles.content}>
        <Text size={11} style={styles.summary} numberOfLines={2}>{t('download_batch_summary', { summary })}</Text>
        {DISPLAY_QUALITIES.map(quality => (
          <CheckBox
            key={quality}
            check={selected == quality}
            need
            label={t(qualityLabelKey(quality))}
            onChange={() => { setSelected(quality) }} />
        ))}
        <Text size={10} style={styles.hint}>{t('download_batch_hint')}</Text>
      </View>
    </ConfirmAlert>
  )
}

const styles = createStyle({
  content: {
    flexGrow: 0,
    flexShrink: 1,
    flexDirection: 'column',
  },
  summary: {
    marginBottom: 6,
    flexWrap: 'wrap',
  },
  hint: {
    marginTop: 6,
    flexWrap: 'wrap',
  },
})
