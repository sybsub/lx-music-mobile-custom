import { memo } from 'react'
import { View, TouchableOpacity } from 'react-native'
import { Icon } from '@/components/common/Icon'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { scaleSizeH } from '@/utils/pixelRatio'
import { LIST_ITEM_HEIGHT } from '@/config/constant'
import { useSongPic } from '@/core/music/picLoader'
import { getSerialFontSize } from '@/utils/serialFont'

export const SONG_ITEM_HEIGHT = scaleSizeH(LIST_ITEM_HEIGHT)

export default memo(({ song, index, onPress, onLongPress, selecting = false, selected = false }: {
  song: LX.Music.MusicInfoLocal
  index: number
  onPress: (song: LX.Music.MusicInfoLocal) => void
  onLongPress?: (song: LX.Music.MusicInfoLocal) => void
  selecting?: boolean
  selected?: boolean
}) => {
  const theme = useTheme()
  const pic = useSongPic(song)
  const desc = [song.singer, song.meta.albumName].filter(Boolean).join(' · ') || song.meta.ext.toUpperCase()
  const ext = song.meta.ext ? song.meta.ext.replace(/^\./, '').toUpperCase() : ''

  return (
    <TouchableOpacity
      style={{ ...styles.item, height: SONG_ITEM_HEIGHT, ...(selected ? { backgroundColor: theme['c-primary-background-hover'] } : null) }}
      onPress={() => { onPress(song) }}
      onLongPress={() => { onLongPress?.(song) }}>
      {selecting
        ? <Icon
            name={selected ? 'checkbox-marked' : 'checkbox-blank-outline'}
            size={17}
            color={selected ? theme['c-primary-font'] : theme['c-font-label']}
            style={styles.index} />
        : <Text style={styles.index} size={getSerialFontSize(index + 1, 12, 30)} numberOfLines={1} color={theme['c-font-label']}>{index + 1}</Text>}
      <Image url={pic} style={styles.pic} />
      <View style={styles.info}>
        <Text numberOfLines={1} color={theme['c-font']}>{song.name}</Text>
        <Text style={styles.desc} size={11} numberOfLines={1} color={theme['c-font-label']}>{desc}</Text>
      </View>
      <View style={styles.tail}>
        {ext
          ? <Text size={9} color={theme['c-font-label']} style={{ ...styles.ext, borderColor: theme['c-border-background'] }}>{ext}</Text>
          : null}
        {song.interval ? <Text size={11} color={theme['c-font-label']}>{song.interval}</Text> : null}
      </View>
    </TouchableOpacity>
  )
})

const styles = createStyle({
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 8,
    paddingRight: 12,
    flexShrink: 1,
  },
  index: {
    width: 30,
    // 强制等宽数字，避免 500 比 497 宽导致同位数显示不一致
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  pic: {
    width: 34,
    height: 34,
    borderRadius: 2,
    marginRight: 8,
  },
  info: {
    flexGrow: 1,
    flexShrink: 1,
    paddingRight: 8,
  },
  desc: {
    paddingTop: 2,
  },
  tail: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexGrow: 0,
    flexShrink: 0,
  },
  ext: {
    borderWidth: 1,
    borderRadius: 2,
    paddingLeft: 3,
    paddingRight: 3,
    paddingTop: 1,
    paddingBottom: 1,
    overflow: 'hidden',
  },
})
