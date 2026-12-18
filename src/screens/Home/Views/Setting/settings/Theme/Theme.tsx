import { memo, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Image, TouchableOpacity, View, type ImageSourcePropType } from 'react-native'
import { applyTheme, setTheme } from '@/core/theme'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'

import SubTitle from '../../components/SubTitle'
import { BG_IMAGES, getAllThemes, getTheme, type LocalTheme } from '@/theme/themes'
import Text from '@/components/common/Text'
import CheckBox from '@/components/common/CheckBox'
import { Icon } from '@/components/common/Icon'
import { createStyle, toast } from '@/utils/tools'
import { scaleSizeH } from '@/utils/pixelRatio'
import ImageBackground from '@/components/common/ImageBackground'
import { isLowApiDevice } from '@/config/constant'
import {
  MAX_CUSTOM_THEMES,
  getCustomThemes,
  getCustomThemesVersion,
  getThemeThumbPath,
  subscribeCustomThemes,
  type CustomTheme,
} from '@/core/customTheme'
import { showThemeEditor } from '@/components/ThemeEditorModal'

const useActive = (id: string) => {
  const activeThemeId = useSettingValue('theme.id')
  const isActive = useMemo(() => activeThemeId == id, [activeThemeId, id])
  return isActive
}

const ThemeItem = ({ id, name, color, image, setTheme }: {
  id: string
  name: string
  color: string
  image?: ImageSourcePropType
  setTheme: (id: string) => void
}) => {
  const theme = useTheme()
  const isActive = useActive(id)

  // 所有主题一直显示，不再需要「更多主题」折叠
  return (
      <TouchableOpacity style={{ ...styles.item, width: scaleSizeH(ITEM_HEIGHT) }} activeOpacity={0.5} onPress={() => { setTheme(id) }}>
        <View style={{ ...styles.colorContent, width: scaleSizeH(COLOR_ITEM_HEIGHT), borderColor: isActive ? color : 'transparent' }}>
          {
            image
              ? <ImageBackground style={{ ...styles.imageContent, width: scaleSizeH(IMAGE_HEIGHT), backgroundColor: color }}
                  imageStyle={{ borderRadius: 4 }}
                  source={image} />
              : <View style={{ ...styles.imageContent, width: scaleSizeH(IMAGE_HEIGHT), backgroundColor: color }}></View>
            }
        </View>
        <Text style={styles.name} size={12} color={isActive ? color : theme['c-font']} numberOfLines={1}>{name}</Text>
      </TouchableOpacity>
  )
}

/** 自定义主题卡片：正方形里显示导入的图片，下方是主题名称 */
const CustomThemeItem = ({ item, onSelect, onLongPress }: {
  item: CustomTheme
  onSelect: (id: string) => void
  onLongPress: (item: CustomTheme) => void
}) => {
  const theme = useTheme()
  const isActive = useActive(item.id)
  const color = item.primary

  return (
    <TouchableOpacity
      style={{ ...styles.item, width: scaleSizeH(ITEM_HEIGHT) }}
      activeOpacity={0.5}
      onPress={() => { onSelect(item.id) }}
      onLongPress={() => { onLongPress(item) }}
      delayLongPress={400}>
      <View style={{ ...styles.colorContent, width: scaleSizeH(COLOR_ITEM_HEIGHT), borderColor: isActive ? color : 'transparent' }}>
        {
          // 卡片只加载 96px 缩略图，绝不碰屏幕尺寸的背景图
          item.thumbFile
            ? <Image
                style={{ ...styles.imageContent, width: scaleSizeH(IMAGE_HEIGHT), backgroundColor: color }}
                source={{ uri: `file://${getThemeThumbPath(item.thumbFile)}` }}
                resizeMode="cover"
                resizeMethod="resize"
                fadeDuration={0} />
            : <View style={{ ...styles.imageContent, width: scaleSizeH(IMAGE_HEIGHT), backgroundColor: color }} />
        }
      </View>
      <Text style={styles.name} size={12} color={isActive ? color : theme['c-font']} numberOfLines={1}>{item.name}</Text>
    </TouchableOpacity>
  )
}

/** 末尾的「添加」卡片，样式与内置主题一致 */
const AddThemeItem = ({ onPress }: { onPress: () => void }) => {
  const theme = useTheme()
  const t = useI18n()
  return (
    <TouchableOpacity style={{ ...styles.item, width: scaleSizeH(ITEM_HEIGHT) }} activeOpacity={0.5} onPress={onPress}>
      <View style={{ ...styles.colorContent, width: scaleSizeH(COLOR_ITEM_HEIGHT), borderColor: 'transparent' }}>
        <View style={{ ...styles.imageContent, ...styles.addBox, width: scaleSizeH(IMAGE_HEIGHT), backgroundColor: theme['c-primary-input-background'] }}>
          {/* 图标字体里没有纯加号，用两根线自绘，保证是标准的「+」 */}
          <View style={styles.plusH}>
            <View style={{ ...styles.plusLine, backgroundColor: theme['c-primary-font'] }} />
            <View style={{ ...styles.plusLineV, backgroundColor: theme['c-primary-font'] }} />
          </View>
        </View>
      </View>
      <Text style={styles.name} size={12} color={theme['c-font']} numberOfLines={1}>{t('theme_custom_add')}</Text>
    </TouchableOpacity>
  )
}

/** 默认只显示当前主题，点它才展开其余主题；避免车机一次渲染大量带图卡片掉帧 */
const MoreBtn = ({ onPress }: { onPress: () => void }) => {
  const theme = useTheme()
  const t = useI18n()
  return (
    <TouchableOpacity style={styles.moreBtn} activeOpacity={0.5} onPress={onPress}>
      <Text size={14} color={theme['c-primary-font']} numberOfLines={1}>{t('setting_basic_theme_more_btn_show')}</Text>
      <Icon name="chevron-right" size={12} color={theme['c-primary-font']} />
    </TouchableOpacity>
  )
}

/** 低版本兜底：一键关掉全部图片背景（主题图、内置主题图、动态封面） */
const LOW_API = isLowApiDevice()

const SolidBackgroundOption = () => {
  const t = useI18n()
  const checked = useSettingValue('theme.lowApiSolidBackground')
  return (
    <View style={styles.option}>
      <CheckBox
        check={checked}
        label={t('theme_custom_solid_bg')}
        onChange={(value: boolean) => {
          updateSetting({ 'theme.lowApiSolidBackground': value })
          void getTheme().then(applyTheme)
        }} />
      <Text style={styles.optionTip} size={11}>{t('theme_custom_solid_bg_tip')}</Text>
    </View>
  )
}

/** 歌单广场封面去圆角/去阴影：不限系统版本，冷启动快照，重启后生效 */
const FlatCoverCellOption = () => {
  const t = useI18n()
  const checked = useSettingValue('compat.flatCoverCell')
  return (
    <View style={styles.option}>
      <CheckBox
        check={checked}
        label={t('compat_flat_cover_cell')}
        onChange={(value: boolean) => {
          updateSetting({ 'compat.flatCoverCell': value })
        }} />
      <Text style={styles.optionTip} size={11}>{t('compat_flat_cover_cell_tip')}</Text>
    </View>
  )
}

/** 全局封面降采样解码：不限系统版本，冷启动快照，重启后生效 */
const ResizeCoverOption = () => {
  const t = useI18n()
  const checked = useSettingValue('compat.resizeCover')
  return (
    <View style={styles.option}>
      <CheckBox
        check={checked}
        label={t('compat_resize_cover')}
        onChange={(value: boolean) => {
          updateSetting({ 'compat.resizeCover': value })
        }} />
      <Text style={styles.optionTip} size={11}>{t('compat_resize_cover_tip')}</Text>
    </View>
  )
}

/** 低版本兜底：切主题只记录、重启后生效，避开全树重建导致的显存累积 */
const DeferApplyOption = () => {
  const t = useI18n()
  const checked = useSettingValue('theme.lowApiDeferThemeApply')
  return (
    <View style={styles.option}>
      <CheckBox
        check={checked}
        label={t('theme_defer_apply')}
        onChange={(value: boolean) => {
          updateSetting({ 'theme.lowApiDeferThemeApply': value })
        }} />
      <Text style={styles.optionTip} size={11}>{t('theme_defer_apply_tip')}</Text>
    </View>
  )
}

interface ThemeInfo {
  themes: Readonly<LocalTheme[]>
  userThemes: LX.Theme[]
  dataPath: string
}
const initInfo: ThemeInfo = { themes: [], userThemes: [], dataPath: '' }

export default memo(() => {
  const t = useI18n()
  const [themeInfo, setThemeInfo] = useState(initInfo)
  const [showAll, setShowAll] = useState(false)
  const activeThemeId = useSettingValue('theme.id')
  const version = useSyncExternalStore(subscribeCustomThemes, getCustomThemesVersion, getCustomThemesVersion)
  const [customThemes, setCustomThemes] = useState<CustomTheme[]>([])

  const setThemeId = useCallback((id: string) => {
    requestAnimationFrame(() => {
      setTheme(id)
    })
  }, [])

  useEffect(() => {
    void getAllThemes().then(setThemeInfo)
  }, [])

  useEffect(() => {
    void getCustomThemes().then(setCustomThemes)
  }, [version])

  const handleAdd = useCallback(() => {
    void getCustomThemes().then(list => {
      if (list.length >= MAX_CUSTOM_THEMES) {
        toast(t('theme_custom_limit', { num: MAX_CUSTOM_THEMES }), 'long')
        return
      }
      showThemeEditor()
    })
  }, [t])

  // 长按不再弹「编辑/删除」菜单，直接进入编辑页；删除按钮在编辑页左下角
  const handleLongPress = useCallback((item: CustomTheme) => {
    showThemeEditor(item)
  }, [])

  // 折叠时在父级过滤，未显示的卡片组件根本不创建，连图片订阅都不发生
  const visibleLocal = showAll
    ? themeInfo.themes
    : themeInfo.themes.filter(item => item.id == activeThemeId)
  const visibleUser = showAll
    ? themeInfo.userThemes
    : themeInfo.userThemes.filter(item => item.id == activeThemeId)
  const visibleCustom = showAll
    ? customThemes
    : customThemes.filter(item => item.id == activeThemeId)
  // 主题信息尚未加载或当前 id 悬空时，至少显示第一个内置主题，避免整块空白
  const localList = !showAll && visibleLocal.length + visibleUser.length + visibleCustom.length == 0
    ? themeInfo.themes.slice(0, 1)
    : visibleLocal

  return (
    <SubTitle title={t('setting_basic_theme')}>
      <View style={styles.list}>
        {
          localList.map(({ id, config }) => {
            return <ThemeItem
              key={id}
              color={config.themeColors['c-theme']}
              image={config.extInfo['bg-image'] ? BG_IMAGES[config.extInfo['bg-image']] : undefined}
              id={id}
              name={t(`theme_${id}`)}
              setTheme={setThemeId} />
          })
        }
        {
          visibleUser.map(({ id, name, config }) => {
            return <ThemeItem
              key={id}
              color={config.themeColors['c-theme']}
              id={id}
              name={name}
              setTheme={setThemeId} />
          })
        }
        {visibleCustom.map(item => (
          <CustomThemeItem key={item.id} item={item} onSelect={setThemeId} onLongPress={handleLongPress} />
        ))}
        {showAll ? <AddThemeItem onPress={handleAdd} /> : null}
      </View>
      {showAll ? null : <MoreBtn onPress={() => { setShowAll(true) }} />}
      <Text style={styles.themeTip} size={11}>{t('theme_custom_no_backup_tip')}</Text>
      <FlatCoverCellOption />
      <ResizeCoverOption />
      {LOW_API ? <DeferApplyOption /> : null}
      {LOW_API ? <SolidBackgroundOption /> : null}
    </SubTitle>
  )
})

const ITEM_HEIGHT = 62
const COLOR_ITEM_HEIGHT = 36
const IMAGE_HEIGHT = 29
const styles = createStyle({
  list: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 5,
  },
  moreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  option: {
    marginTop: 12,
    marginRight: 12,
  },
  optionTip: {
    marginTop: 4,
    marginRight: 12,
  },
  themeTip: {
    marginTop: 8,
    marginRight: 12,
  },
  item: {
    alignItems: 'center',
  },
  colorContent: {
    height: COLOR_ITEM_HEIGHT,
    borderRadius: 4,
    borderWidth: 1.6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageContent: {
    height: IMAGE_HEIGHT,
    borderRadius: 4,
  },
  addBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  plusH: {
    width: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plusLine: {
    position: 'absolute',
    width: 14,
    height: 1.6,
    borderRadius: 1,
  },
  plusLineV: {
    position: 'absolute',
    width: 1.6,
    height: 14,
    borderRadius: 1,
  },
  name: {
    marginTop: 2,
  },
})
