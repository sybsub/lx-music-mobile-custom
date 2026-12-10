import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Image, ScrollView, TextInput, TouchableOpacity, View } from 'react-native'

import Modal, { type ModalType } from '@/components/common/Modal'
import ChoosePath, { type ChoosePathType } from '@/components/common/ChoosePath'
import Slider from '@/components/common/Slider'
import Input from '@/components/common/Input'
import Text from '@/components/common/Text'
import Button from '@/components/common/Button'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import { setSpText } from '@/utils/pixelRatio'
import {
  DEFAULT_THEME_OPACITY,
  DEFAULT_THEME_PRIMARY,
  MAX_CUSTOM_THEMES,
  buildCustomThemeObject,
  deleteCustomTheme,
  getThemeThumbPath,
  importThemeImage,
  isNameValid,
  parseRgb,
  removeThemeImage,
  rgbString,
  saveCustomTheme,
  toastThemeImageError,
  type CustomTheme,
} from '@/core/customTheme'
import { applyTheme, setTheme } from '@/core/theme'
import settingState from '@/store/setting/state'

// ---------------- 全局单例 ----------------
let target: CustomTheme | null = null
let visible = false
let seq = 0
const listeners = new Set<() => void>()
const emit = () => { for (const l of listeners) l() }
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => { listeners.delete(l) }
}
const getSnapshot = () => `${visible ? 1 : 0}_${seq}`

/** 不传主题 = 新增；传主题 = 编辑 */
export const showThemeEditor = (theme?: CustomTheme) => {
  target = theme ?? null
  visible = true
  seq++
  emit()
}
const hide = () => { visible = false; emit() }

// ---------------- 取色器 ----------------
const PRESET_COLORS = [
  'rgb(77, 175, 124)', 'rgb(52, 152, 219)', 'rgb(77, 131, 175)', 'rgb(245, 171, 53)',
  'rgb(188, 128, 68)', 'rgb(214, 69, 65)', 'rgb(241, 130, 141)', 'rgb(155, 89, 182)',
  'rgb(108, 122, 137)', 'rgb(51, 110, 123)', 'rgb(79, 98, 208)', 'rgb(190, 190, 190)',
  'rgb(74, 55, 82)', 'rgb(87, 144, 167)', 'rgb(47, 47, 47)', 'rgb(192, 57, 43)',
  'rgb(33, 33, 33)', 'rgb(255, 255, 255)',
]

/** 滑块右侧的数字：可直接点击手动填入，实时 clamp 到 0-max，滑块与输入双向同步 */
const NumberInput = ({ value, max, onChange }: {
  value: number
  max: number
  onChange: (value: number) => void
}) => {
  const theme = useTheme()
  const [text, setText] = useState(String(Math.round(value)))
  const focusedRef = useRef(false)

  useEffect(() => {
    // 正在输入时不覆盖用户敲的内容，其余情况跟随滑块/外部值
    if (!focusedRef.current) setText(String(Math.round(value)))
  }, [value])

  const handleChange = (input: string) => {
    const cleaned = input.replace(/[^0-9]/g, '').slice(0, 3)
    setText(cleaned)
    if (cleaned) onChange(Math.min(max, Math.max(0, Number(cleaned))))
  }

  return (
    <TextInput
      style={{ ...styles.numberInput, color: theme['c-font-label'], fontSize: setSpText(11) }}
      value={text}
      onChangeText={handleChange}
      onFocus={() => { focusedRef.current = true }}
      onBlur={() => {
        focusedRef.current = false
        setText(String(Math.round(value)))
      }}
      keyboardType="numeric"
      maxLength={3}
      selectTextOnFocus
      underlineColorAndroid="transparent"
      returnKeyType="done" />
  )
}

const ColorPicker = ({ value, onConfirm, onCancel }: {
  value: string
  onConfirm: (color: string) => void
  onCancel: () => void
}) => {
  const t = useI18n()
  const theme = useTheme()
  const initial = useMemo(() => parseRgb(value), [value])
  const [r, setR] = useState(initial[0])
  const [g, setG] = useState(initial[1])
  const [b, setB] = useState(initial[2])
  const current = rgbString(r, g, b)

  const setChannel = (index: number, val: number) => {
    const next: [number, number, number] = [r, g, b]
    next[index] = Math.round(val)
    setR(next[0]); setG(next[1]); setB(next[2])
  }

  return (
    <View>
      <Text size={13} style={styles.fieldLabel}>{t('theme_custom_color_picker')}</Text>
      <View style={styles.previewRow}>
        <View style={{ ...styles.colorPreview, backgroundColor: current }} />
        <Text size={12} color={theme['c-font-label']}>{current}</Text>
      </View>
      <View style={styles.palette}>
        {PRESET_COLORS.map(color => (
          <TouchableOpacity
            key={color}
            style={{ ...styles.paletteItem, backgroundColor: color }}
            onPress={() => {
              const [pr, pg, pb] = parseRgb(color)
              setR(pr); setG(pg); setB(pb)
            }} />
        ))}
      </View>
      {([['R', r, 0], ['G', g, 1], ['B', b, 2]] as const).map(([label, val, index]) => (
        <View key={label} style={styles.sliderRow}>
          <Text size={12} style={styles.sliderLabel}>{label}</Text>
          <Slider
            value={val}
            minimumValue={0}
            maximumValue={255}
            step={1}
            onValueChange={v => { setChannel(index, v) }} />
          <NumberInput value={val} max={255} onChange={v => { setChannel(index, v) }} />
        </View>
      ))}
      <View style={styles.pickerBtns}>
        <Button style={styles.btn} onPress={onCancel}>
          <Text size={13} color={theme['c-button-font']}>{t('theme_custom_cancel')}</Text>
        </Button>
        <Button style={styles.btn} onPress={() => { onConfirm(current) }}>
          <Text size={13} color={theme['c-button-font']}>{t('theme_custom_confirm')}</Text>
        </Button>
      </View>
    </View>
  )
}

// ---------------- 编辑弹窗 ----------------
const IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'webp']

const fileUri = (path: string): string => {
  if (path.startsWith('file://') || path.startsWith('content://') || path.startsWith('http')) return path
  return `file://${path}`
}

export default () => {
  const t = useI18n()
  const theme = useTheme()
  const key = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const modalRef = useRef<ModalType>(null)
  const choosePathRef = useRef<ChoosePathType>(null)
  const [chooseVisible, setChooseVisible] = useState(false)

  const [name, setName] = useState('')
  const [primary, setPrimary] = useState(DEFAULT_THEME_PRIMARY)
  const [opacity, setOpacity] = useState(DEFAULT_THEME_OPACITY)
  const [sourcePath, setSourcePath] = useState('')
  const [existingImage, setExistingImage] = useState('')
  const [existingThumb, setExistingThumb] = useState('')
  const [showPicker, setShowPicker] = useState(false)
  const [saving, setSaving] = useState(false)
  // 用 state 而非 ref 控制删除按钮：ref 在 useEffect 里赋值，首次打开编辑页时
  // footer 会先于 useEffect 渲染，用 ref 会导致删除按钮不出现
  const [editingId, setEditingId] = useState('')
  const editingRef = useRef<CustomTheme | null>(null)
  /** 新选的图已由原生层压成小图，这里只存背景图与缩略图两个文件名 */
  const [pending, setPending] = useState<{ imageFile: string, thumbFile: string } | null>(null)

  useEffect(() => {
    if (!visible) return
    const item = target
    editingRef.current = item
    setEditingId(item?.id ?? '')
    setName(item?.name ?? '')
    setPrimary(item?.primary ?? DEFAULT_THEME_PRIMARY)
    setOpacity(item?.opacity ?? DEFAULT_THEME_OPACITY)
    setSourcePath('')
    setPending(null)
    setExistingImage(item?.imageFile ?? '')
    setExistingThumb(item?.thumbFile ?? '')
    setShowPicker(false)
    setSaving(false)
    requestAnimationFrame(() => modalRef.current?.setVisible(true))
  }, [key])

  const previewUri = pending?.thumbFile
    ? fileUri(getThemeThumbPath(pending.thumbFile))
    : existingThumb
      ? fileUri(getThemeThumbPath(existingThumb))
      : ''

  const chooseImage = () => {
    const options = { title: t('theme_custom_image_choose'), dirOnly: false, filter: IMAGE_EXTS }
    if (chooseVisible) choosePathRef.current?.show(options)
    else {
      setChooseVisible(true)
      requestAnimationFrame(() => { choosePathRef.current?.show(options) })
    }
  }

  const onSelectedImage = async(path: string) => {
    try {
      const result = await importThemeImage(path)
      // 重选时清掉上一次生成的临时小图，避免留下孤儿文件
      if (pending) await removeThemeImage(pending.imageFile, pending.thumbFile)
      setPending(result)
      setSourcePath(path)
    } catch (err) {
      toastThemeImageError(err)
    }
  }

  const canSave = isNameValid(name) && !!(pending ?? existingImage) && !saving

  const handleSave = async() => {
    if (!canSave) {
      toast(t('theme_custom_save_require'), 'long')
      return
    }
    setSaving(true)
    const editing = editingRef.current
    // 新生成的两个小图在保存成功前都算临时文件，失败要清掉
    let created: { imageFile: string, thumbFile: string } | null = pending
    try {
      const imageFile = pending?.imageFile ?? existingImage
      const thumbFile = pending?.thumbFile ?? existingThumb
      const item = await saveCustomTheme({
        name: name.trim(),
        primary,
        opacity: Math.round(opacity),
        imageFile,
        thumbFile,
      }, editing?.id)
      created = null
      if (editing && (editing.imageFile != imageFile || editing.thumbFile != thumbFile)) {
        await removeThemeImage(editing.imageFile, editing.thumbFile)
      }
      // 正在使用的主题被编辑时立即生效
      if (editing && settingState.setting['theme.id'] == editing.id) {
        applyTheme(buildCustomThemeObject(item))
      }
      toast(t('theme_custom_saved'))
      setPending(null)
      modalRef.current?.setVisible(false)
      hide()
    } catch (err) {
      if (created) await removeThemeImage(created.imageFile, created.thumbFile)
      const code = (err as Error)?.message
      if (code == 'THEME_LIMIT') toast(t('theme_custom_limit', { num: MAX_CUSTOM_THEMES }), 'long')
      else if (code == 'INVALID_NAME') toast(t('theme_custom_name_invalid'), 'long')
      else toastThemeImageError(err)
    } finally {
      setSaving(false)
    }
  }

  const handleCancel = () => {
    // 取消时删掉本次生成的临时小图，原主题保持原样
    if (pending) void removeThemeImage(pending.imageFile, pending.thumbFile)
    setPending(null)
    setSourcePath('')
    modalRef.current?.setVisible(false)
    hide()
  }

  /** 编辑页左下角删除：按需求点击直接删除，不再弹二次确认 */
  const handleDelete = async() => {
    const editing = editingRef.current
    if (!editing) return
    const isUsing = settingState.setting['theme.id'] == editing.id
    try {
      await deleteCustomTheme(editing.id)
      // 正在使用的主题被删除：切回第一个内置主题并立即生效
      if (isUsing) setTheme('green')
      toast(t('theme_custom_deleted'))
      if (pending) await removeThemeImage(pending.imageFile, pending.thumbFile)
      setPending(null)
      modalRef.current?.setVisible(false)
      hide()
    } catch {
      toast(t('theme_custom_delete_failed'), 'long')
    }
  }

  return (
    <>
    <Modal ref={modalRef} bgHide={false} onHide={hide}>
      <View style={styles.overlay}>
        <View style={{ ...styles.panel, backgroundColor: theme['c-content-background'] }}>
          <View style={styles.header}>
            <Text size={15}>{editingRef.current ? t('theme_custom_edit_title') : t('theme_custom_add_title')}</Text>
          </View>
          <ScrollView style={styles.body} keyboardShouldPersistTaps="always">
            {showPicker
              ? <ColorPicker
                  value={primary}
                  onConfirm={color => { setPrimary(color); setShowPicker(false) }}
                  onCancel={() => { setShowPicker(false) }} />
              : <>
                  <Text size={13} style={styles.fieldLabel}>{t('theme_custom_name')}</Text>
                  <Input
                    style={styles.textInput}
                    size={13}
                    value={name}
                    onChangeText={setName}
                    placeholder={t('theme_custom_name_tip')} />

                  <Text size={13} style={styles.fieldLabel}>{t('theme_custom_image')}</Text>
                  <TouchableOpacity style={styles.imageRow} onPress={chooseImage}>
                    {previewUri
                      ? <Image source={{ uri: previewUri }} style={styles.imagePreview} resizeMode="cover" resizeMethod="resize" fadeDuration={0} />
                      : <View style={{ ...styles.imagePreview, ...styles.imagePlaceholder, backgroundColor: theme['c-primary-input-background'] }}>
                          <Icon name="album" size={22} color={theme['c-font-label']} />
                        </View>}
                    <View style={styles.imageInfo}>
                      <Text size={12} numberOfLines={1}>{sourcePath ? sourcePath.split('/').pop() : existingImage ? t('theme_custom_image_ready') : t('theme_custom_image_none')}</Text>
                      <Text size={11} color={theme['c-font-label']}>{t('theme_custom_image_tip')}</Text>
                    </View>
                  </TouchableOpacity>

                  <View style={styles.sliderRow}>
                    <Text size={13} style={styles.opacityLabel}>{t('theme_custom_opacity')}</Text>
                    <Slider
                      value={opacity}
                      minimumValue={0}
                      maximumValue={100}
                      step={1}
                      onValueChange={setOpacity} />
                    <NumberInput value={opacity} max={100} onChange={setOpacity} />
                  </View>

                  <Text size={13} style={styles.fieldLabel}>{t('theme_custom_color')}</Text>
                  <TouchableOpacity
                    style={styles.colorRow}
                    onPress={() => { setShowPicker(true) }}>
                    <View style={{ ...styles.colorSwatch, backgroundColor: primary }} />
                    <Text size={12} style={styles.colorText}>{primary}</Text>
                    <Text size={12} color={theme['c-primary-font']}>{t('theme_custom_color_choose')}</Text>
                  </TouchableOpacity>
                </>}
          </ScrollView>
          {showPicker
            ? null
            : <View style={styles.footer}>
                {editingId
                  ? <Button style={styles.btn} onPress={() => { void handleDelete() }}>
                      <Text size={13} color={theme['c-button-font']}>{t('theme_custom_delete')}</Text>
                    </Button>
                  : null}
                <View style={styles.footerSpacer} />
                <Button style={styles.btn} onPress={handleCancel}>
                  <Text size={13} color={theme['c-button-font']}>{t('theme_custom_cancel')}</Text>
                </Button>
                <Button style={[styles.btn, { opacity: canSave ? 1 : 0.4 }]} disabled={!canSave} onPress={() => { void handleSave() }}>
                  <Text size={13} color={theme['c-button-font']}>{t('theme_custom_save')}</Text>
                </Button>
              </View>}
        </View>
      </View>
    </Modal>
    {chooseVisible
      ? <ChoosePath ref={choosePathRef} onConfirm={path => { void onSelectedImage(path) }} />
      : null}
    </>
  )
}

const styles = createStyle({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
    paddingLeft: 16,
    paddingRight: 16,
  },
  panel: {
    width: '100%',
    maxHeight: '86%',
    borderRadius: 6,
    overflow: 'hidden',
  },
  header: {
    paddingLeft: 16,
    paddingRight: 16,
    paddingTop: 12,
    paddingBottom: 8,
  },
  body: {
    paddingLeft: 16,
    paddingRight: 16,
  },
  fieldLabel: {
    marginTop: 10,
    marginBottom: 6,
  },
  textInput: {
    height: 34,
    backgroundColor: 'rgba(128,128,128,0.12)',
    borderRadius: 3,
  },
  imageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  imagePreview: {
    width: 64,
    height: 64,
    borderRadius: 4,
  },
  imagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageInfo: {
    flex: 1,
    gap: 4,
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    minHeight: 40,
  },
  opacityLabel: {
    width: 76,
  },
  sliderLabel: {
    width: 20,
  },
  numberInput: {
    width: 38,
    textAlign: 'right',
    paddingTop: 2,
    paddingBottom: 2,
    paddingLeft: 3,
    paddingRight: 3,
    borderRadius: 3,
    backgroundColor: 'rgba(128,128,128,0.12)',
  },
  colorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  colorSwatch: {
    width: 30,
    height: 30,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.4)',
  },
  colorText: {
    flex: 1,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  colorPreview: {
    width: 46,
    height: 46,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.4)',
  },
  palette: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    marginTop: 10,
  },
  paletteItem: {
    width: 30,
    height: 30,
    borderRadius: 3,
  },
  pickerBtns: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 12,
    marginBottom: 12,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 16,
    paddingRight: 16,
    paddingTop: 10,
    paddingBottom: 14,
  },
  footerSpacer: {
    flex: 1,
  },
  btn: {
    paddingLeft: 16,
    paddingRight: 16,
    paddingTop: 8,
    paddingBottom: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(128,128,128,0.18)',
  },
})
