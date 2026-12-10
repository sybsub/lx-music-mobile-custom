import { useEffect, useMemo, useRef, useState } from 'react'
import { View, FlatList, TouchableOpacity } from 'react-native'
import Text from '@/components/common/Text'
import ButtonPrimary from '@/components/common/ButtonPrimary'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { confirmDialog, createStyle, toast } from '@/utils/tools'
import playerState from '@/store/player/state'
import {
  cancelScan,
  clearLocalMusicSongs,
  initLocalMusic,
  removeLocalMusicSongs,
  scanLocalMusic,
  useLocalMusicKeyword,
  useLocalMusicState,
} from '@/core/localMusic'
import PathModal, { type PathModalType } from './components/PathModal'
import AddedPathsModal, { type AddedPathsModalType } from './components/AddedPathsModal'
import HeaderSearch from './components/HeaderSearch'
import SongItem, { SONG_ITEM_HEIGHT } from './components/SongItem'
import {
  playLocalSessionIndex,
  refreshLocalSessionQueue,
  stopLocalSessionPlayback,
} from '@/core/player/player'
import {
  isLocalSessionActive,
  setPreferredShuffle,
  startLocalSession,
} from '@/core/localMusic/playbackSession'

const shorten = (path: string) => {
  let readable = path
  try {
    readable = decodeURIComponent(path)
  } catch {
    readable = path
  }
  const isSaf = readable.startsWith('content://')
  const parts = readable.split('/')
  let tail = parts[parts.length - 1] || parts[parts.length - 2] || readable
  // content://.../tree/primary:Music 只显示冒号后的目录名，避免出现 %3A 这类转义
  if (tail.includes(':')) tail = tail.slice(tail.lastIndexOf(':') + 1)
  const label = isSaf ? `SAF: ${tail}` : tail
  return label.length > 26 ? label.slice(0, 26) + '…' : label
}

/** 顶部操作图标：图标 + 下方文字说明 */
const ActionButton = ({ icon, label, onPress, disabled = false, width = 44 }: {
  icon: string
  label: string
  onPress: () => void
  disabled?: boolean
  width?: number
}) => {
  const theme = useTheme()
  return (
    <TouchableOpacity
      style={{ ...styles.actionBtn, width, opacity: disabled ? 0.4 : 1 }}
      onPress={onPress}
      disabled={disabled}>
      <Icon name={icon} size={19} color={theme['c-primary-font']} />
      <Text size={10} color={theme['c-font-label']} numberOfLines={1} style={styles.actionLabel}>{label}</Text>
    </TouchableOpacity>
  )
}

export default () => {
  const t = useI18n()
  const theme = useTheme()
  const state = useLocalMusicState()
  // 搜索框已移到顶部标题栏，关键词通过 core 共享
  const keyword = useLocalMusicKeyword()
  const pathModalRef = useRef<PathModalType>(null)
  const addedModalRef = useRef<AddedPathsModalType>(null)
  const [selecting, setSelecting] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])

  useEffect(() => {
    void initLocalMusic()
  }, [])

  const songs = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    if (!kw) return state.songs
    return state.songs.filter(song =>
      song.name.toLowerCase().includes(kw) ||
      song.singer.toLowerCase().includes(kw) ||
      song.meta.albumName.toLowerCase().includes(kw))
  }, [state.songs, keyword])

  const handleScan = () => {
    if (state.scanning) cancelScan()
    else void scanLocalMusic()
  }

  const exitSelecting = () => {
    setSelecting(false)
    setSelectedIds([])
  }

  // 本地音乐始终作为一条独立会话播放：切歌只在本列表内走，
  // 单曲本地读不到会联网找歌，连续失败由会话统一计数并决定是否停止。
  // 直接点列表歌曲沿用用户上次选的顺序/随机模式。
  const handleSongPress = (song: LX.Music.MusicInfoLocal) => {
    if (selecting) {
      setSelectedIds(prev => prev.includes(song.id) ? prev.filter(id => id != song.id) : [...prev, song.id])
      return
    }
    const index = Math.max(0, songs.findIndex(item => item.id == song.id))
    startLocalSession(songs, index)
    void playLocalSessionIndex(index)
  }

  const handleLongPress = (song: LX.Music.MusicInfoLocal) => {
    setSelecting(true)
    setSelectedIds(prev => prev.includes(song.id) ? prev : [...prev, song.id])
  }

  const handlePlayAll = (shuffle: boolean) => {
    if (!songs.length) return
    setPreferredShuffle(shuffle)
    // 随机模式下第一首也随机取，不能固定从列表第一首开始；
    // 之后每首播完继续由会话的随机索引逻辑接着随机。
    const startIndex = shuffle && songs.length > 1
      ? Math.floor(Math.random() * songs.length)
      : 0
    startLocalSession(songs, startIndex, shuffle)
    void playLocalSessionIndex(startIndex)
  }

  const handleDelete = async(deleteFiles: boolean) => {
    if (!selectedIds.length) {
      toast(t('local_music_multi_empty'))
      return
    }
    const ids = selectedIds.slice()
    const confirmed = await confirmDialog({
      message: t(deleteFiles ? 'local_music_multi_delete_confirm' : 'local_music_multi_remove_confirm', { num: ids.length }),
      confirmButtonText: t('confirm'),
      cancelButtonText: t('cancel'),
    })
    if (!confirmed) return

    const { remaining, failedFiles } = await removeLocalMusicSongs(ids, deleteFiles)
    exitSelecting()

    const idSet = new Set(ids)
    const currentId = playerState.playMusicInfo.musicInfo?.id
    if (isLocalSessionActive() && currentId && idSet.has(currentId)) {
      // 正在播的本地歌被删掉：停止播放
      await stopLocalSessionPlayback()
    } else if (isLocalSessionActive()) {
      // 当前歌还在（或播的是与本会话无关的在线歌）：不打断，按新列表续播
      refreshLocalSessionQueue(remaining)
    }
    // 会话不活跃时说明现在播的是在线歌单里的歌，完全保持原样

    toast(t('local_music_delete_done', { num: ids.length }), 'long')
    if (failedFiles) toast(t('local_music_delete_file_failed', { num: failedFiles }), 'long')
  }

  return (
    <View style={styles.container}>
      {/* 两行摘要 + 带文字说明的图标操作区；多选时左侧可点击取消、右侧换成两个删除按钮 */}
      <View style={styles.header}>
        {selecting
          ? <TouchableOpacity style={styles.summary} onPress={exitSelecting}>
              <Text size={13} numberOfLines={1}>{t('local_music_multi_title', { num: selectedIds.length })}</Text>
            </TouchableOpacity>
          : <View style={styles.summary}>
              <Text size={13} numberOfLines={1}>
                {t('local_music_summary_paths', { num: state.paths.length })}
              </Text>
              <Text size={13} color={theme['c-font-label']} numberOfLines={1} style={styles.summaryLine}>
                {t('local_music_summary_songs', { num: state.songs.length })}
              </Text>
            </View>}
        <View style={styles.actions}>
          {selecting
            ? <>
                <ActionButton
                  icon="minus-box"
                  label={t('local_music_multi_remove')}
                  width={70}
                  onPress={() => { void handleDelete(false) }}
                  disabled={!selectedIds.length} />
                <ActionButton
                  icon="remove"
                  label={t('local_music_multi_delete')}
                  width={70}
                  onPress={() => { void handleDelete(true) }}
                  disabled={!selectedIds.length} />
              </>
            : <>
                <ActionButton
                  icon="list-order"
                  label={t('local_music_action_order')}
                  onPress={() => { handlePlayAll(false) }}
                  disabled={!songs.length} />
                <ActionButton
                  icon="list-random"
                  label={t('local_music_action_shuffle')}
                  onPress={() => { handlePlayAll(true) }}
                  disabled={!songs.length} />
                <ActionButton
                  icon="eraser"
                  label={t('local_music_action_clear')}
                  onPress={clearLocalMusicSongs}
                  disabled={state.scanning || !state.songs.length} />
                <ActionButton
                  icon="available_updates"
                  label={t('local_music_action_scan')}
                  onPress={handleScan} />
                <ActionButton
                  icon="sd-card"
                  label={t('local_music_action_add')}
                  onPress={() => { pathModalRef.current?.show() }} />
                <ActionButton
                  icon="add_folder"
                  label={t('local_music_action_added')}
                  onPress={() => { addedModalRef.current?.show() }} />
              </>}
        </View>
      </View>

      {/* 搜索框独占列表上方一行，不再挤占全局标题栏的标题宽度 */}
      <HeaderSearch />

      {state.scanning
        ? <Text size={11} color={theme['c-font-label']} style={styles.progress} numberOfLines={1}>
            {t('local_music_scan_progress', {
              dirs: state.progress.dirs,
              files: state.progress.files,
              current: shorten(state.progress.current || '...'),
            })}
          </Text>
        : null}

      <FlatList
        style={styles.list}
        data={songs}
        keyExtractor={item => item.id}
        getItemLayout={(_data, index) => ({ length: SONG_ITEM_HEIGHT, offset: SONG_ITEM_HEIGHT * index, index })}
        extraData={`${selecting}:${selectedIds.join(',')}`}
        renderItem={({ item, index }) => (
          <SongItem
            song={item}
            index={index}
            onPress={handleSongPress}
            onLongPress={handleLongPress}
            selecting={selecting}
            selected={selectedSet.has(item.id)} />
        )}
        removeClippedSubviews
        initialNumToRender={20}
        maxToRenderPerBatch={20}
        windowSize={11}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Icon name="sd-card" size={34} color={theme['c-font-label']} />
            <Text size={12} color={theme['c-font-label']} style={styles.emptyText}>
              {state.paths.length ? t('local_music_empty_songs') : t('local_music_empty_paths')}
            </Text>
            {!state.paths.length
              ? <ButtonPrimary size={12} onPress={() => { pathModalRef.current?.show() }}>
                  {t('local_music_add_path')}
                </ButtonPrimary>
              : null}
          </View>
        }
      />

      {/* 播放控制统一交给全局原本的播放条：原生内核的状态会同步到 playerState，
          播放/暂停/切歌按钮也由 ControlBtn 转发过来，不再叠加第二条播放条。 */}
      <PathModal ref={pathModalRef} />
      <AddedPathsModal ref={addedModalRef} />
    </View>
  )
}

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'column',
    width: '100%',
    minWidth: 0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 6,
    paddingTop: 6,
    paddingBottom: 6,
    flexGrow: 0,
    flexShrink: 0,
  },
  summary: {
    flexGrow: 1,
    flexShrink: 1,
    paddingRight: 6,
    justifyContent: 'center',
  },
  summaryLine: {
    marginTop: 3,
  },
  actions: {
    // 图标区按内容宽度收拢，不再 flexGrow 平分屏幕，把宽度让给左侧文本
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexGrow: 0,
    flexShrink: 0,
  },
  actionBtn: {
    // 按最长文本（3 个汉字）统一宽度，各图标间距一致
    width: 44,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 3,
  },
  actionLabel: {
    marginTop: 3,
  },
  progress: {
    paddingLeft: 12,
    paddingRight: 12,
    paddingBottom: 4,
  },
  list: {
    // flexBasis: 0 -> 列表严格占据除顶部固定区域以外的剩余高度
    flex: 1,
    minHeight: 1,
  },
  empty: {
    paddingTop: 50,
    alignItems: 'center',
    gap: 10,
  },
  emptyText: {
    marginBottom: 6,
  },
})
