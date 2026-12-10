import { useMemo, useState, useRef, memo, useEffect } from 'react'
import { FlatList, TouchableOpacity, View } from 'react-native'

import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import Image from '@/components/common/Image'
import Badge from '@/components/common/Badge'
import CheckBox from '@/components/common/CheckBox'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import { sizeFormate } from '@/utils'
import { useSongPic } from '@/core/music/picLoader'
import { qualityLabelKey } from '@/core/music/quality'
import {
  useDownloadTasks,
  useDownloadDir,
  pauseDownloadTask,
  resumeDownloadTask,
  removeDownloadTask,
  removeDownloadTasks,
  clearCompletedTasks,
  playDownloadedTask,
  retryDownloadMetadata,
  type DownloadTask,
} from '@/core/download'
import type { MetadataKey, MetadataStatus } from '@/core/download/metadata'
import DownloadPathModal, { type DownloadPathModalType } from './components/DownloadPathModal'

type Tab = 'active' | 'done'

const statusKeys = {
  waiting: 'download_status_waiting',
  downloading: 'download_status_downloading',
  paused: 'download_status_paused',
  error: 'download_status_error',
  completed: 'download_status_completed',
} as const

/** 一次移除操作的上下文：ids 为任务 id，mode 决定提示文案与默认是否删文件 */
interface RemoveContext {
  ids: string[]
  mode: 'active' | 'done' | 'batch' | 'clear'
}

const META_KEYS: MetadataKey[] = ['tags', 'cover', 'lyric']
const metaKeys = {
  tags: 'download_meta_tags',
  cover: 'download_meta_cover',
  lyric: 'download_meta_lyric',
} as const

/** 已完成任务下方显示标签/封面/歌词写入状态，失败可点整行重试 */
const MetadataRow = memo(({ status, onRetry }: {
  status: MetadataStatus
  onRetry: () => void
}) => {
  const theme = useTheme()
  const t = useI18n()
  const hasFail = META_KEYS.some(key => status[key] == 'fail')
  return (
    <TouchableOpacity
      style={styles.metaRow}
      disabled={!hasFail}
      onPress={hasFail ? onRetry : undefined}>
      {META_KEYS.map(key => {
        const state = status[key]
        const icon = state == 'success' ? 'checkbox-marked' : 'checkbox-blank-outline'
        return (
          <View key={key} style={styles.metaItem}>
            <Icon
              name={icon}
              size={12}
              color={state == 'fail' ? theme['c-350'] : state == 'success' ? theme['c-primary'] : theme['c-font-label']} />
            <Text size={10} color={state == 'fail' ? theme['c-350'] : theme['c-font-label']}>
              {t(metaKeys[key])}
            </Text>
          </View>
        )
      })}
      {hasFail
        ? <Text size={10} color={theme['c-350']}>{t('download_meta_retry')}</Text>
        : null}
    </TouchableOpacity>
  )
})

const TaskItem = memo(({
  task, completed, selecting, selected, onPress, onLongPress, onRemove, onRetryMetadata,
}: {
  task: DownloadTask
  completed: boolean
  selecting: boolean
  selected: boolean
  onPress: (task: DownloadTask) => void
  onLongPress: (task: DownloadTask) => void
  onRemove: (task: DownloadTask) => void
  onRetryMetadata: (task: DownloadTask) => void
}) => {
  const theme = useTheme()
  const t = useI18n()
  const pic = useSongPic(task.musicInfo)
  const percent = task.total > 0
    ? Math.min(100, Math.round(task.downloaded / task.total * 100))
    : 0

  const statusText = (() => {
    if (task.status == 'error') return task.error || t(statusKeys.error)
    if (task.status == 'downloading') {
      return `${percent}%${task.speed ? ` · ${task.speed}` : ''} · ${sizeFormate(task.downloaded)}${task.total ? ` / ${sizeFormate(task.total)}` : ''}`
    }
    if (completed) return `${t(statusKeys.completed)}${task.total ? ` · ${sizeFormate(task.total)}` : ''}`
    return t(statusKeys[task.status])
  })()

  return (
    <TouchableOpacity
      activeOpacity={0.5}
      onPress={() => { onPress(task) }}
      onLongPress={() => { onLongPress(task) }}
      style={{
        ...styles.item,
        borderBottomColor: theme['c-border-background'],
        ...(selected ? { backgroundColor: theme['c-primary-background-hover'] } : null),
      }}>
      {selecting
        ? <Icon
            name={selected ? 'checkbox-marked' : 'checkbox-blank-outline'}
            size={19}
            color={selected ? theme['c-primary'] : theme['c-font-label']}
            style={styles.selectIcon} />
        : null}
      <Image url={pic} style={styles.pic} />
      <View style={styles.info}>
        <View style={styles.titleRow}>
          <Text numberOfLines={1} style={styles.name}>{task.musicInfo.name}</Text>
          <Badge>{t(qualityLabelKey(task.quality))}</Badge>
        </View>
        <Text size={11} numberOfLines={1} color={theme['c-font-label']}>{task.musicInfo.singer}</Text>
        <View style={{ ...styles.progressTrack, backgroundColor: theme['c-primary-background'] }}>
          <View style={{
            ...styles.progressFill,
            width: `${completed ? 100 : percent}%`,
            backgroundColor: task.status == 'error' ? theme['c-350'] : theme['c-primary'],
          }} />
        </View>
        <View style={styles.statusRow}>
          <Text size={10} numberOfLines={1} color={theme['c-font-label']} style={styles.statusText}>{statusText}</Text>
          <Text size={10} numberOfLines={1} color={theme['c-font-label']}>{task.fileName}</Text>
        </View>
        {task.downgraded
          ? <Text size={10} color={theme['c-350']}>
              {t('download_downgraded')}：{t(qualityLabelKey(task.quality))}
            </Text>
          : null}
        {completed && task.metadataStatus
          ? <MetadataRow status={task.metadataStatus} onRetry={() => { onRetryMetadata(task) }} />
          : null}
      </View>
      {!selecting
        ? <View style={styles.actions}>
            {completed
              ? <TouchableOpacity style={styles.iconBtn} onPress={() => { playDownloadedTask(task) }}>
                  <Icon name="play" size={18} color={theme['c-primary-font']} />
                </TouchableOpacity>
              : task.status == 'downloading'
                ? <TouchableOpacity style={styles.iconBtn} onPress={() => { pauseDownloadTask(task.id) }}>
                    <Icon name="pause" size={18} color={theme['c-primary-font']} />
                  </TouchableOpacity>
                : <TouchableOpacity style={styles.iconBtn} onPress={() => { resumeDownloadTask(task.id) }}>
                    <Icon name={task.status == 'waiting' ? 'play' : 'available_updates'} size={18} color={theme['c-primary-font']} />
                  </TouchableOpacity>}
            <TouchableOpacity style={styles.iconBtn} onPress={() => { onRemove(task) }}>
              <Icon name="remove" size={16} color={theme['c-font-label']} />
            </TouchableOpacity>
          </View>
        : null}
    </TouchableOpacity>
  )
})

export default () => {
  const theme = useTheme()
  const t = useI18n()
  const tasks = useDownloadTasks()
  const downloadDir = useDownloadDir()
  const [tab, setTab] = useState<Tab>('active')
  const [selecting, setSelecting] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [removeContext, setRemoveContext] = useState<RemoveContext | null>(null)
  const [deleteFile, setDeleteFile] = useState(false)
  const removeAlertRef = useRef<ConfirmAlertType>(null)
  const pathModalRef = useRef<DownloadPathModalType>(null)

  const { active, done } = useMemo(() => ({
    active: tasks.filter(task => task.status != 'completed'),
    done: tasks.filter(task => task.status == 'completed'),
  }), [tasks])
  const list = tab == 'active' ? active : done
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])

  // 切到下载中页时自动退出多选，避免选中项残留在另一个页签
  useEffect(() => {
    if (tab == 'active') exitSelecting()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])

  // 任务被移除后清掉已失效的选中项
  useEffect(() => {
    setSelectedIds(prev => {
      const alive = new Set(tasks.map(task => task.id))
      const next = prev.filter(id => alive.has(id))
      return next.length == prev.length ? prev : next
    })
  }, [tasks])

  function exitSelecting() {
    setSelecting(false)
    setSelectedIds([])
  }

  const handlePress = (task: DownloadTask) => {
    if (selecting) {
      setSelectedIds(prev => prev.includes(task.id) ? prev.filter(id => id != task.id) : [...prev, task.id])
    } else if (task.status == 'completed') {
      playDownloadedTask(task)
    }
  }

  const handleLongPress = (task: DownloadTask) => {
    if (tab != 'done') return
    setSelecting(true)
    setSelectedIds(prev => prev.includes(task.id) ? prev : [...prev, task.id])
  }

  const openRemove = (context: RemoveContext) => {
    setRemoveContext(context)
    // 下载中的任务必然删除未写完的文件；已完成任务由用户勾选决定
    setDeleteFile(context.mode == 'active')
    requestAnimationFrame(() => removeAlertRef.current?.setVisible(true))
  }

  const handleRemoveConfirm = () => {
    // 先取快照：setVisible(false) 会同步触发 onHide → setRemoveContext(null)
    const context = removeContext
    const shouldDelete = deleteFile
    removeAlertRef.current?.setVisible(false)
    setRemoveContext(null)
    if (!context) return
    if (context.mode == 'clear') {
      void clearCompletedTasks(shouldDelete)
    } else if (context.ids.length == 1 && context.mode != 'batch') {
      void removeDownloadTask(context.ids[0], shouldDelete || context.mode == 'active')
    } else {
      void removeDownloadTasks(context.ids, shouldDelete)
    }
    exitSelecting()
  }

  const handleBatchRemove = () => {
    if (!selectedIds.length) {
      toast(t('download_multi_empty'))
      return
    }
    openRemove({ ids: selectedIds.slice(), mode: 'batch' })
  }

  const removeMessage = (() => {
    if (!removeContext) return ''
    if (removeContext.mode == 'active') return t('download_remove_confirm')
    if (removeContext.mode == 'clear') return t('download_clear_confirm')
    return t('download_remove_message', { num: removeContext.ids.length })
  })()

  return (
    <View style={styles.container}>
      <View style={{ ...styles.tabs, borderBottomColor: theme['c-border-background'] }}>
        <TouchableOpacity
          style={{ ...styles.tab, backgroundColor: tab == 'active' ? theme['c-button-background'] : 'rgba(0,0,0,0)' }}
          onPress={() => { setTab('active') }}>
          <Text size={12} color={tab == 'active' ? theme['c-button-font'] : theme['c-font']}>{t('download_tab_active')} ({active.length})</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={{ ...styles.tab, backgroundColor: tab == 'done' ? theme['c-button-background'] : 'rgba(0,0,0,0)' }}
          onPress={() => { setTab('done') }}>
          <Text size={12} color={tab == 'done' ? theme['c-button-font'] : theme['c-font']}>{t('download_tab_done')} ({done.length})</Text>
        </TouchableOpacity>
        <View style={styles.tabSpacer} />
        {tab == 'done' && done.length
          ? <>
              <TouchableOpacity style={styles.toolBtn} onPress={() => { selecting ? exitSelecting() : setSelecting(true) }}>
                <Text size={11} color={theme['c-font-label']}>{t(selecting ? 'cancel' : 'download_multi_select')}</Text>
              </TouchableOpacity>
              {!selecting
                ? <TouchableOpacity
                    style={styles.toolBtn}
                    onPress={() => { openRemove({ ids: done.map(task => task.id), mode: 'clear' }) }}>
                    <Text size={11} color={theme['c-font-label']}>{t('download_clear_completed')}</Text>
                  </TouchableOpacity>
                : null}
            </>
          : null}
        <TouchableOpacity
          style={styles.pathBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          onPress={() => { pathModalRef.current?.show() }}>
          <Icon name="setting" size={15} color={theme['c-font-label']} />
        </TouchableOpacity>
      </View>

      {selecting && tab == 'done'
        ? <View style={{ ...styles.multiBar, borderBottomColor: theme['c-border-background'] }}>
            <TouchableOpacity style={styles.multiTitle} onPress={exitSelecting}>
              <Text size={12} numberOfLines={1}>{t('download_multi_title', { num: selectedIds.length })}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.toolBtn}
              onPress={() => { setSelectedIds(selectedIds.length == done.length ? [] : done.map(task => task.id)) }}>
              <Text size={11} color={theme['c-font-label']}>{t('download_multi_select_all')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.toolBtn} onPress={handleBatchRemove}>
              <Text size={11} color={theme['c-primary']}>{t('download_multi_remove')}</Text>
            </TouchableOpacity>
          </View>
        : null}

      {/* 保存目录固定在任务列表上方，始终可见；长路径自动换行加高 */}
      <TouchableOpacity
        style={{ ...styles.pathBar, borderBottomColor: theme['c-border-background'] }}
        onPress={() => { pathModalRef.current?.show() }}>
        <Icon name="add_folder" size={13} color={theme['c-font-label']} style={styles.pathIcon} />
        <Text size={10} color={theme['c-font-label']} style={styles.pathBarText}>
          {t('download_path_label', { path: downloadDir })}
        </Text>
      </TouchableOpacity>

      <FlatList
        style={styles.list}
        data={list}
        keyExtractor={item => item.id}
        extraData={`${selecting}:${selectedIds.join(',')}`}
        renderItem={({ item }) => (
          <TaskItem
            task={item}
            completed={item.status == 'completed'}
            selecting={selecting && tab == 'done'}
            selected={selectedSet.has(item.id)}
            onPress={handlePress}
            onLongPress={handleLongPress}
            onRemove={task => { openRemove({ ids: [task.id], mode: task.status == 'completed' ? 'done' : 'active' }) }}
            onRetryMetadata={task => {
              void retryDownloadMetadata(task.id)
              toast(t('download_meta_retry_done'))
            }} />
        )}
        ListEmptyComponent={<Text style={styles.empty} size={12} color={theme['c-font-label']}>{t('download_empty')}</Text>}
      />

      <DownloadPathModal ref={pathModalRef} />

      <ConfirmAlert
        ref={removeAlertRef}
        title={t('download_remove_title')}
        bgHide={false}
        onConfirm={handleRemoveConfirm}
        onCancel={() => { setRemoveContext(null) }}
        onHide={() => { setRemoveContext(null) }}>
        <View style={styles.removeContent}>
          <Text size={12}>{removeMessage}</Text>
          {removeContext?.mode == 'active'
            ? <Text size={11} color={theme['c-font-label']} style={styles.hint}>{t('download_remove_active_hint')}</Text>
            : null}
          {removeContext && removeContext.mode != 'active'
            ? <CheckBox
                check={deleteFile}
                label={t('download_remove_file')}
                size={0.85}
                onChange={setDeleteFile} />
            : null}
        </View>
      </ConfirmAlert>
    </View>
  )
}

const styles = createStyle({
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    flexWrap: 'wrap',
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 10,
  },
  container: {
    flex: 1,
    flexDirection: 'column',
  },
  tabs: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    paddingLeft: 8,
    paddingRight: 10,
    borderBottomWidth: 1,
    flexGrow: 0,
    flexShrink: 0,
  },
  tab: {
    paddingLeft: 12,
    paddingRight: 12,
    paddingTop: 6,
    paddingBottom: 6,
    borderRadius: 4,
    marginRight: 6,
  },
  tabSpacer: {
    flex: 1,
  },
  toolBtn: {
    paddingLeft: 6,
    paddingRight: 4,
  },
  pathBtn: {
    paddingLeft: 6,
    paddingRight: 2,
    justifyContent: 'center',
  },
  multiBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 36,
    paddingLeft: 12,
    paddingRight: 10,
    borderBottomWidth: 1,
    flexGrow: 0,
    flexShrink: 0,
  },
  multiTitle: {
    flex: 1,
    minWidth: 0,
  },
  list: {
    flex: 1,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 6,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  selectIcon: {
    marginRight: 10,
  },
  pic: {
    width: 44,
    height: 44,
    borderRadius: 3,
    marginRight: 10,
  },
  info: {
    flex: 1,
    minWidth: 0,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
  },
  name: {
    flexShrink: 1,
    marginRight: 6,
  },
  progressTrack: {
    height: 3,
    borderRadius: 2,
    marginTop: 5,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    minWidth: 0,
  },
  statusText: {
    flexShrink: 1,
    marginRight: 8,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexGrow: 0,
    flexShrink: 0,
  },
  iconBtn: {
    width: 34,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeContent: {
    width: 270,
    maxWidth: '100%',
    flexGrow: 0,
    flexShrink: 0,
  },
  hint: {
    marginTop: 8,
  },
  empty: {
    textAlign: 'center',
    paddingTop: 40,
  },
  pathBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 12,
    paddingTop: 7,
    paddingBottom: 7,
    borderBottomWidth: 1,
    flexGrow: 0,
    flexShrink: 0,
  },
  pathIcon: {
    marginRight: 6,
    flexGrow: 0,
    flexShrink: 0,
  },
  pathBarText: {
    flex: 1,
    minWidth: 0,
    flexWrap: 'wrap',
  },
})
