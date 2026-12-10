import { View } from 'react-native'
import Input from '@/components/common/Input'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { setLocalMusicKeyword, useLocalMusicKeyword } from '@/core/localMusic'

/**
 * 本地歌曲列表上方的搜索框。
 * 之前放在全局标题栏里，大字体时会挤占标题宽度导致标题换行；
 * 现在独占列表上方一行，标题栏恢复单行显示。
 *
 * 高度必须显式固定并禁止 flex 伸缩：页面容器是 flex:1 的 column，
 * 只写 minHeight 会被布局拉伸成占据大半屏的色块。height 交给
 * createStyle 缩放（内部乘 global.lx.fontSize），仍会随全局字号变大。
 */
export default () => {
  const theme = useTheme()
  const t = useI18n()
  const keyword = useLocalMusicKeyword()

  return (
    <View style={{
      ...styles.wrap,
      backgroundColor: theme['c-primary-input-background'],
    }}>
      <Icon name="search-2" size={13} color={theme['c-font-label']} />
      <Input
        style={styles.input}
        size={11}
        value={keyword}
        onChangeText={setLocalMusicKeyword}
        clearBtn
        placeholder={t('local_music_search')} />
    </View>
  )
}

const styles = createStyle({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexGrow: 0,
    flexShrink: 0,
    height: 38,
    borderRadius: 4,
    paddingLeft: 8,
    paddingRight: 4,
    marginLeft: 8,
    marginRight: 8,
    marginTop: 6,
    marginBottom: 2,
    overflow: 'hidden',
  },
  input: {
    flex: 1,
    minWidth: 0,
    // 与 Input 内部默认高度一致，避免大字号时文字被裁
    height: 32,
  },
})
