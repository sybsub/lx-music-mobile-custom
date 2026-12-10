import { getData, saveData } from '@/plugins/storage'
import { existsFile, privateStorageDirectoryPath, unlink } from '@/utils/fs'
import { toast } from '@/utils/tools'
import { isLowApiDevice } from '@/config/constant'
import settingState from '@/store/setting/state'
import { prepareThemeImage } from '@/utils/themeImage'

/** 自定义主题 id 前缀，用于与内置主题区分 */
export const CUSTOM_THEME_PREFIX = 'custom_theme_'
/** 低配车机内存更紧，主题数量上限收紧；图片已在原生层压到屏幕分辨率 */
export const MAX_CUSTOM_THEMES = isLowApiDevice() ? 3 : 5

/**
 * 低版本兜底开关：开启后完全不渲染图片背景，只保留主色与遮罩。
 * 万一车机仍然卡顿，用户可以一键退回纯色背景。
 */
export const solidBackground = (): boolean =>
  isLowApiDevice() && settingState.setting['theme.lowApiSolidBackground']
/** 绿意盎然的主色，作为新增主题的默认取色 */
export const DEFAULT_THEME_PRIMARY = 'rgb(77, 175, 124)'
export const DEFAULT_THEME_OPACITY = 50
/** 主题名称最多 4 个汉字宽度（半角字符算 0.5） */
export const MAX_THEME_NAME_WIDTH = 8

const STORAGE_KEY = '@custom_theme_meta_v1'
export const CUSTOM_THEME_IMAGE_DIR = privateStorageDirectoryPath + '/theme_images'

export interface CustomThemeMeta {
  /** 主题名称（最多 4 个汉字宽度） */
  name: string
  /** 主色，rgb(r, g, b) */
  primary: string
  /** 遮罩浓度 0-100，0 图片最清晰，100 完全盖住 */
  opacity: number
  /** 已降采样到屏幕尺寸的 JPEG 文件名（私有目录内，不含路径） */
  imageFile: string
  /** 96px 缩略图文件名；主题设置页只加载它，不碰背景图 */
  thumbFile: string
}

export interface CustomTheme extends CustomThemeMeta {
  id: string
  createdAt: number
}

// ---------- 名称宽度 ----------
export const getNameWidth = (name: string): number => {
  let width = 0
  for (const ch of name) width += ch.codePointAt(0)! > 0xff ? 2 : 1
  return width
}
export const isNameValid = (name: string): boolean => {
  const trimmed = name.trim()
  return !!trimmed && getNameWidth(trimmed) <= MAX_THEME_NAME_WIDTH
}

// ---------- 色阶生成（与 theme/themes/utils.js 的构建期算法保持一致） ----------
const shade = (p: number, color: string): string => {
  const [a, b, c, d] = color.split(',')
  const n = p < 0
  const t = n ? 0 : 255 * p
  const P = n ? 1 + p : 1 - p
  const r = (v: string) => parseInt(v[3] == 'a' ? v.slice(5) : v.slice(4), 10)
  return `rgb${d ? 'a(' : '('}${Math.round(r(a) * P + t)},${Math.round(parseInt(b) * P + t)},${Math.round(parseInt(c) * P + t)}${d ? `,${d}` : ')'}`
}

const alphaShade = (p: number, color: string): string => {
  const [r0, g0, b0, a0] = color.split(',')
  const r = r0[3] == 'a' ? r0.slice(5) : r0.slice(4)
  let a = a0 ? parseFloat(a0) : 1
  const n = p < 0
  if (a0) {
    a = a - (n ? (1 - a) * p : a * p)
    a = n ? Math.max(0, a) : Math.min(1, a)
  } else {
    a = 1 - p
    a = Math.min(1, a)
  }
  return `rgba(${parseInt(r)}, ${parseInt(g0)}, ${parseInt(b0)}, ${a.toFixed(2)})`
}

/** 由主色生成完整色阶（与内置主题同一套公式） */
export const createThemeColors = (primary: string, font = 'rgb(33,33,33)', isDark = false): Record<string, string> => {
  const colors: Record<string, string> = { 'c-primary': primary }

  let pre = primary
  for (let i = 1; i < 11; i++) {
    pre = shade(isDark ? 0.2 : -0.1, pre)
    colors[`c-primary-dark-${i * 100}`] = pre
    for (let j = 1; j < 10; j++) {
      colors[`c-primary-dark-${i * 100}-alpha-${j * 100}`] = alphaShade(0.1 * j, pre)
      colors[`c-primary-alpha-${j * 100}`] = alphaShade(0.1 * j, primary)
    }
  }
  pre = primary
  for (let i = 1; i < 10; i++) {
    pre = shade(isDark ? -0.1 : 0.2, pre)
    colors[`c-primary-light-${i * 100}`] = pre
    for (let j = 1; j < 10; j++) {
      colors[`c-primary-light-${i * 100}-alpha-${j * 100}`] = alphaShade(0.1 * j, pre)
    }
  }
  pre = shade(isDark ? -0.35 : 1, pre)
  colors['c-primary-light-1000'] = pre
  for (let j = 1; j < 10; j++) {
    colors[`c-primary-light-1000-alpha-${j * 100}`] = alphaShade(0.1 * j, pre)
  }
  colors['c-theme'] = isDark ? colors['c-primary-light-900'] : primary

  colors['c-1000'] = font
  for (let i = 1; i < 21; i++) {
    colors[`c-${String(1000 - 50 * i).padStart(3, '0')}`] = shade((isDark ? -0.05 : 0.05) * i, font)
  }
  return colors
}

/** 从 rgb(...) / rgba(...) 里取出 r, g, b */
export const parseRgb = (color: string): [number, number, number] => {
  const parts = color.replace(/^rgba?\(/, '').replace(/\)$/, '').split(',')
  const num = (v: string) => Math.max(0, Math.min(255, Math.round(Number(v) || 0)))
  return [num(parts[0] ?? '0'), num(parts[1] ?? '0'), num(parts[2] ?? '0')]
}
export const rgbString = (r: number, g: number, b: number): string => `rgb(${r}, ${g}, ${b})`

/** 把用户参数转成运行时 LX.Theme（图片/遮罩完全由本主题决定，不沿用内置主题） */
export const buildCustomThemeObject = (item: CustomTheme): LX.Theme => {
  const themeColors = createThemeColors(item.primary)
  const maskRgb = parseRgb(themeColors['c-primary-light-800']).join(',')
  const alpha = (Math.max(0, Math.min(100, item.opacity)) / 100).toFixed(2)
  const theme = {
    id: item.id,
    name: item.name,
    isDark: false,
    isCustom: true,
    config: {
      themeColors,
      extInfo: {
        'c-app-background': 'rgba(0, 0, 0, 0)',
        'c-main-background': `rgba(${maskRgb}, ${alpha})`,
        'bg-image': solidBackground() ? '' : item.imageFile,
        'bg-image-position': 'center',
        'bg-image-size': 'cover',
        'c-badge-primary': item.primary,
        'c-badge-secondary': item.primary,
        'c-badge-tertiary': item.primary,
        'custom-primary': item.primary,
        'custom-opacity': String(item.opacity),
      },
    },
  }
  return theme as unknown as LX.Theme
}

// ---------- 存储与订阅 ----------
let themesCache: CustomTheme[] | null = null
let version = 0
const listeners = new Set<() => void>()
const emit = () => { version++; for (const l of listeners) l() }
export const subscribeCustomThemes = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const getCustomThemesVersion = () => version

export const getCustomThemes = async(): Promise<CustomTheme[]> => {
  if (themesCache) return themesCache
  const cached = (await getData<CustomTheme[]>(STORAGE_KEY)) ?? []
  // 主题整体不随备份迁移：换设备或重装后元数据可能还在、图片却不在。
  // 这里把悬空项剔掉，避免拿不存在的路径去渲染背景图。
  const valid: CustomTheme[] = []
  for (const item of cached) {
    if (!item || typeof item.imageFile != 'string' || !item.imageFile) continue
    if (!await existsFile(getThemeImagePath(item.imageFile))) continue
    if (item.thumbFile && !await existsFile(getThemeThumbPath(item.thumbFile))) item.thumbFile = ''
    valid.push(item)
  }
  // 缓存只在本模块内读写，初始化期间并发调用由 initCustomThemes 串行触发
  // eslint-disable-next-line require-atomic-updates
  themesCache = valid
  if (valid.length != cached.length) void saveData(STORAGE_KEY, valid)
  return valid
}
export const getCustomThemesSync = (): CustomTheme[] => themesCache ?? []

const persist = async(list: CustomTheme[]) => {
  themesCache = list
  await saveData(STORAGE_KEY, list)
  emit()
}

/** 初始化缓存，供 getTheme() 同步查询 */
export const initCustomThemes = async() => { await getCustomThemes() }
export const findCustomTheme = (id: string): CustomTheme | undefined => getCustomThemesSync().find(item => item.id == id)
export const isCustomThemeId = (id: string): boolean => id.startsWith(CUSTOM_THEME_PREFIX)

export const getThemeImagePath = (imageFile: string): string => `${CUSTOM_THEME_IMAGE_DIR}/${imageFile}`
export const getThemeThumbPath = (thumbFile: string): string => `${CUSTOM_THEME_IMAGE_DIR}/${thumbFile}`

/**
 * 选图后交给原生层降采样，返回可直接写进元数据的两个文件名。
 * 原图不读进 JS、不落盘保留；输出尺寸按当前设备屏幕计算，
 * 因此图片与设备绑定，也就不参与任何备份导入导出。
 */
export const importThemeImage = async(srcPath: string): Promise<{ imageFile: string, thumbFile: string }> => {
  const { bg, thumb } = await prepareThemeImage(srcPath, CUSTOM_THEME_IMAGE_DIR)
  return { imageFile: bg, thumbFile: thumb }
}

export const removeThemeImage = async(imageFile: string, thumbFile?: string) => {
  if (imageFile) await unlink(getThemeImagePath(imageFile)).catch(() => {})
  if (thumbFile) await unlink(getThemeThumbPath(thumbFile)).catch(() => {})
}

export const generateThemeId = (): string => `${CUSTOM_THEME_PREFIX}${Date.now()}_${Math.random().toString(36).slice(2, 8)}`

/** 新增或替换主题；数量超上限时抛错 */
export const saveCustomTheme = async(meta: CustomThemeMeta, editId?: string): Promise<CustomTheme> => {
  const list = await getCustomThemes()
  const name = meta.name.trim()
  if (!isNameValid(name)) throw new Error('INVALID_NAME')
  if (editId) {
    const index = list.findIndex(item => item.id == editId)
    if (index < 0) throw new Error('THEME_NOT_FOUND')
    const old = list[index]
    list[index] = { ...old, ...meta, name }
    await persist([...list])
    return list[index]
  }
  if (list.length >= MAX_CUSTOM_THEMES) throw new Error('THEME_LIMIT')
  const item: CustomTheme = { ...meta, name, id: generateThemeId(), createdAt: Date.now() }
  await persist([...list, item])
  return item
}

export const deleteCustomTheme = async(id: string): Promise<void> => {
  const list = await getCustomThemes()
  const target = list.find(item => item.id == id)
  if (!target) return
  await removeThemeImage(target.imageFile, target.thumbFile)
  await persist(list.filter(item => item.id != id))
}

export const toastThemeImageError = (err: unknown) => {
  const e = err as (Error & { code?: string }) | null
  // RN 原生 promise.reject(code, message) 会把 code 挂在 error.code 上
  const code = e?.code ?? e?.message ?? String(err)
  const key = {
    UNSUPPORTED_IMAGE: 'theme_custom_image_unsupported',
    INVALID_IMAGE: 'theme_custom_image_invalid',
    IMAGE_TOO_LARGE: 'theme_custom_image_too_large',
    IMAGE_OPEN_FAILED: 'theme_custom_image_open_failed',
    IMAGE_DECODE_FAILED: 'theme_custom_image_decode_failed',
    IMAGE_WRITE_FAILED: 'theme_custom_image_write_failed',
    NO_IMAGE_MODULE: 'theme_custom_image_engine_missing',
    IMAGE_PROCESS_FAILED: 'theme_custom_image_invalid',
  }[code] ?? 'theme_custom_image_invalid'
  toast(global.i18n.t(key as Parameters<typeof global.i18n.t>[0]), 'long')
}
