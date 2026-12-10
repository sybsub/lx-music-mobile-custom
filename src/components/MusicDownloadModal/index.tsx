import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { View } from 'react-native'

import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Text from '@/components/common/Text'
import CheckBox from '@/components/common/CheckBox'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { getData, saveData } from '@/plugins/storage'
import { getAvailableQualities, type QualityOption } from '@/core/music/quality'
import { fetchWyQualityDetail, mergeQualityDetail, type ExtraQuality } from '@/core/music/wyQualityDetail'
import { addDownloadTask } from '@/core/download'

export const LAST_QUALITY_KEY = '@lxm_download_last_quality_v1'

/**
 * 全局单例：任意歌曲菜单里的「下载」都可以直接调 showMusicDownload()，
 * 不必在每个页面重复挂载弹窗，风格也统一走当前项目的 ConfirmAlert / CheckBox。
 */
let current: LX.Music.MusicInfoOnline | null = null
let visible = false
const listeners = new Set<() => void>()
const emit = () => { for (const listener of listeners) listener() }
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const getSnapshot = () => `${visible ? '1' : '0'}_${current?.id ?? ''}`

export const showMusicDownload = (musicInfo: LX.Music.MusicInfoOnline) => {
  current = musicInfo
  visible = true
  emit()
}

const hide = () => {
  visible = false
  current = null
  emit()
}

export default () => {
  const t = useI18n()
  const alertRef = useRef<ConfirmAlertType>(null)
  const [selected, setSelected] = useState<LX.Quality>('128k')
  // 补全结果与歌曲 id 绑定，切歌后的旧请求不会污染新弹窗
  const [extra, setExtra] = useState<{ id: string, list: ExtraQuality[] }>({ id: '', list: [] })
  const [loadingDetail, setLoadingDetail] = useState(false)
  // 只在「可见性 / 歌曲 id」变化时重渲染，避免每次 emit 都刷新
  const key = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const info = current
  const extraList = info && extra.id == info.id ? extra.list : []
  const options: QualityOption[] = info && visible ? getAvailableQualities(info, extraList) : []
  const detailInfo = info && extraList.length ? mergeQualityDetail(info, extraList) : info

  useEffect(() => {
    if (!visible || !info) return
    let active = true
    const songId = String(info.id)
    setExtra({ id: songId, list: [] })
    setLoadingDetail(info.source == 'wy')

    const opts = getAvailableQualities(info)
    if (!opts.length) {
      setSelected('128k')
    } else {
      void getData<LX.Quality>(LAST_QUALITY_KEY).then(last => {
        if (!active) return
        setSelected(last && opts.some(option => option.quality == last) ? last : opts[0].quality)
      })
    }
    requestAnimationFrame(() => alertRef.current?.setVisible(true))

    // 网易云的高阶音质（Atmos / 母带）搜索接口不返回，需额外查详情接口。
    // 先展示已有档位，补全成功后追加，不阻塞用户操作。
    if (info.source == 'wy') {
      void fetchWyQualityDetail(info).then(result => {
        if (!active) return
        setExtra({ id: songId, list: result })
        setLoadingDetail(false)
        if (result.length) {
          const merged = getAvailableQualities(info, result)
          setSelected(prev => merged.some(option => option.quality == prev) ? prev : merged[0]?.quality ?? prev)
        }
      })
    }
    return () => { active = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const handleConfirm = () => {
    alertRef.current?.setVisible(false)
    const option = options.find(item => item.quality == selected) ?? options[0]
    if (detailInfo && option) {
      addDownloadTask(detailInfo, option.quality, option.requestQuality, option.sizeBytes)
    }
    void saveData(LAST_QUALITY_KEY, selected)
    hide()
  }

  return (
    <ConfirmAlert
      ref={alertRef}
      title={info ? t('download_quality_title', { name: info.name, singer: info.singer }) : ''}
      confirmText={t('download_quality_confirm')}
      bgHide={false}
      disabledConfirm={!options.length}
      onConfirm={handleConfirm}
      onHide={hide}>
      <View style={styles.content}>
        {options.length
          ? options.map(option => (
            <CheckBox
              key={option.quality}
              check={selected == option.quality}
              need
              label={`${option.unknown ? option.raw : t(option.label)}${option.size ? ` (${option.size})` : ''}`}
              onChange={() => { setSelected(option.quality) }} />
          ))
          : <Text size={12}>{loadingDetail ? t('download_quality_loading') : t('download_quality_empty')}</Text>}
        {loadingDetail && options.length
          ? <Text size={10}>{t('download_quality_loading')}</Text>
          : null}
        {options.length
          ? <Text size={10} style={styles.hint}>{t('download_quality_hint')}</Text>
          : null}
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
  hint: {
    marginTop: 6,
    flexWrap: 'wrap',
  },
})
