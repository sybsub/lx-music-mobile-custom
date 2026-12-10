import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { View, ScrollView, TouchableOpacity, useWindowDimensions } from 'react-native'
import Clipboard from '@react-native-clipboard/clipboard'
import Modal, { type ModalType } from '@/components/common/Modal'
import Button from '@/components/common/Button'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { confirmDialog, createStyle, toast } from '@/utils/tools'
import { removeAllLocalMusicPaths, removeLocalMusicPath, useLocalMusicState } from '@/core/localMusic'
import { runLocalPlaybackDiagnostics } from '@/core/localMusic/diagnostics'

export interface AddedPathsModalType {
  show: () => void
}

/**
 * 已添加扫描目录管理：逐条删除 + 清除全部 + 本地播放诊断。
 * 用原生 Modal 自建卡片（而不是 ConfirmAlert），避免嵌套 ScrollView 抢滚动。
 *
 * 注意：卡片上不能再挂 onStartShouldSetResponder，否则会吃掉内部 ScrollView
 * 的触摸事件，导致横屏时诊断信息「看不全又拉不动」。
 */
export default forwardRef<AddedPathsModalType, {}>((props, ref) => {
  const t = useI18n()
  const theme = useTheme()
  const state = useLocalMusicState()
  const modalRef = useRef<ModalType>(null)
  const [diagLines, setDiagLines] = useState<string[] | null>(null)
  const [diagRunning, setDiagRunning] = useState(false)
  const { width, height } = useWindowDimensions()
  // 横屏/车机屏高较小时按窗口高度收缩，保证标题、按钮和滚动区都可见
  const cardHeight = Math.min(520, Math.round(height * 0.86))
  const cardWidth = Math.min(420, Math.round(width * 0.9))

  useImperativeHandle(ref, () => ({
    show() {
      setDiagLines(null)
      modalRef.current?.setVisible(true)
    },
  }))

  const handleDiagnostics = () => {
    const filePath = state.songs[0]?.meta.filePath
    if (!filePath) {
      toast(t('local_music_diag_no_song'))
      return
    }
    setDiagRunning(true)
    void runLocalPlaybackDiagnostics(filePath)
      .then(setDiagLines)
      .catch((err: any) => { setDiagLines(['诊断失败: ' + (err?.message ?? String(err))]) })
      .finally(() => { setDiagRunning(false) })
  }

  const handleCopyDiagnostics = () => {
    if (!diagLines) return
    Clipboard.setString(diagLines.join('\n'))
    toast(t('local_music_diag_copied'))
  }

  const close = () => modalRef.current?.setVisible(false)

  const handleClearAll = async() => {
    if (!state.paths.length) return
    const confirmed = await confirmDialog({
      message: t('local_music_clear_all_paths_confirm'),
      confirmButtonText: t('confirm'),
      cancelButtonText: t('cancel'),
    })
    if (!confirmed) return
    removeAllLocalMusicPaths()
    toast(t('local_music_clear_all_paths_done'))
    close()
  }

  // 诊断内容长、需要上下滑动；此时禁用「点背景关闭」，否则手指滑到卡片外
  // 会被当成点背景，弹窗直接消失，导致后半段信息根本看不了。
  return (
    <Modal ref={modalRef} bgHide={!diagLines} keyHide statusBarPadding bgColor="rgba(0,0,0,0.45)">
      <View style={styles.overlay}>
        <View style={{ ...styles.card, height: cardHeight, width: cardWidth, backgroundColor: theme['c-content-background'] }}>
          <Text style={styles.title}>
            {diagLines ? t('local_music_diag_btn') : t('local_music_added_paths_title')}
          </Text>
          <ScrollView
            style={styles.list}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator
            nestedScrollEnabled
            keyboardShouldPersistTaps={'always'}>
            {diagLines
              ? diagLines.map((line, index) => (
                  <Text key={index} size={10} style={styles.diagLine}>{line}</Text>
                ))
              : <>
                  {state.paths.map(path => (
                    <View key={path} style={{ ...styles.item, borderBottomColor: theme['c-border-background'] }}>
                      <Icon name="add_folder" size={15} color={theme['c-primary-font']} style={styles.itemIcon} />
                      {/* 完整路径多行显示，便于区分相似的 content:// 授权目录 */}
                      <Text size={11} style={styles.path}>{path}</Text>
                      <TouchableOpacity style={styles.removeBtn} onPress={() => { removeLocalMusicPath(path) }}>
                        <Icon name="close" size={14} color={theme['c-font-label']} />
                      </TouchableOpacity>
                    </View>
                  ))}
                  {!state.paths.length
                    ? <Text size={11} color={theme['c-font-label']}>{t('local_music_added_paths_empty')}</Text>
                    : null}
                </>}
          </ScrollView>
          <View style={styles.buttons}>
            {diagLines
              ? <>
                  <Button
                    style={{ ...styles.btn, backgroundColor: theme['c-button-background'] }}
                    onPress={() => { setDiagLines(null) }}>
                    <Text size={11} color={theme['c-button-font']}>{t('local_music_diag_back')}</Text>
                  </Button>
                  <Button
                    style={{ ...styles.btn, backgroundColor: theme['c-button-background'] }}
                    onPress={handleCopyDiagnostics}>
                    <Text size={11} color={theme['c-button-font']}>{t('local_music_diag_copy')}</Text>
                  </Button>
                </>
              : <>
                  <Button
                    style={{ ...styles.btn, backgroundColor: theme['c-button-background'] }}
                    disabled={diagRunning}
                    onPress={handleDiagnostics}>
                    <Text size={11} color={theme['c-button-font']}>
                      {diagRunning ? t('local_music_diag_running') : t('local_music_diag_btn')}
                    </Text>
                  </Button>
                  <Button
                    style={{ ...styles.btn, backgroundColor: theme['c-button-background'] }}
                    disabled={!state.paths.length}
                    onPress={() => { void handleClearAll() }}>
                    <Text size={11} color={theme['c-button-font']}>{t('local_music_clear_all_paths')}</Text>
                  </Button>
                </>}
            <Button style={{ ...styles.btn, backgroundColor: theme['c-button-background'] }} onPress={close}>
              <Text size={11} color={theme['c-button-font']}>{t('close')}</Text>
            </Button>
          </View>
        </View>
      </View>
    </Modal>
  )
})

const styles = createStyle({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  card: {
    maxWidth: '100%',
    maxHeight: '88%',
    borderRadius: 8,
    padding: 14,
    flexGrow: 0,
    flexShrink: 1,
  },
  title: {
    marginBottom: 8,
    flexGrow: 0,
    flexShrink: 0,
  },
  list: {
    // 卡片有明确高度，列表独占剩余空间，内容多时在这里滚动
    flex: 1,
    minHeight: 1,
    marginBottom: 10,
  },
  listContent: {
    flexGrow: 1,
    paddingBottom: 4,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 8,
    gap: 8,
    borderBottomWidth: 1,
  },
  itemIcon: {
    marginTop: 2,
  },
  path: {
    flexShrink: 1,
    flexGrow: 1,
  },
  removeBtn: {
    padding: 4,
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
    flexGrow: 0,
    flexShrink: 0,
  },
  diagLine: {
    paddingVertical: 3,
    flexShrink: 1,
  },
  btn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 4,
  },
})
