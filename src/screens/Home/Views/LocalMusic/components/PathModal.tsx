import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react'
import { Platform, View, ScrollView, TouchableOpacity } from 'react-native'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Input from '@/components/common/Input'
import Text from '@/components/common/Text'
import Button from '@/components/common/Button'
import ChoosePath, { type ChoosePathType } from '@/components/common/ChoosePath'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import { useUnmounted } from '@/utils/hooks'
import {
  addLocalMusicPath,
  discoverStoragePaths,
  getHiddenPaths,
  hideCandidatePath,
  loadHiddenPaths,
  restoreHiddenPaths,
  selectStorageFolder,
  validatePath,
  type StoragePath,
} from '@/core/localMusic'

export interface PathModalType {
  show: () => void
}

/**
 * 只有 Android 11 (API 30)+ 才展示系统文件夹授权入口。
 *
 * ACTION_OPEN_DOCUMENT_TREE 依赖系统 DocumentsUI，很多车机 ROM（含 GKUI
 * Android 5.1）把它裁剪掉了，原生层会直接抛
 * "No Activity found to handle Intent"。而这些低版本本来就能直接读 U 盘路径，
 * 并不需要 SAF；Android 11+ 的 scoped storage 才真正需要它。
 */
const SAF_MIN_API = 30
const safSupported = Platform.OS != 'android' || Number(Platform.Version) >= SAF_MIN_API

export default forwardRef<PathModalType, {}>((props, ref) => {
  const t = useI18n()
  const theme = useTheme()
  const confirmAlertRef = useRef<ConfirmAlertType>(null)
  const choosePathRef = useRef<ChoosePathType>(null)
  const isUnmounted = useUnmounted()
  const [paths, setPaths] = useState<StoragePath[]>([])
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(false)
  const [hiddenCount, setHiddenCount] = useState(0)

  /** 重新发现候选路径，并过滤掉用户手动删除过的项 */
  const reload = useCallback(() => {
    setLoading(true)
    void Promise.all([discoverStoragePaths(), loadHiddenPaths()])
      .then(([list, hidden]) => {
        if (isUnmounted.current) return
        const hiddenSet = new Set(hidden)
        setPaths(list.filter(item => !hiddenSet.has(item.path)))
        setHiddenCount(hidden.length)
      })
      .catch(() => { if (!isUnmounted.current) setPaths([]) })
      .finally(() => { if (!isUnmounted.current) setLoading(false) })
  }, [isUnmounted])

  useImperativeHandle(ref, () => ({
    show() {
      setText('')
      setPaths([])
      setHiddenCount(getHiddenPaths().length)
      confirmAlertRef.current?.setVisible(true)
      reload()
    },
  }))

  const close = () => confirmAlertRef.current?.setVisible(false)

  const addPath = (path: string) => {
    if (addLocalMusicPath(path)) toast(t('local_music_path_added'))
    else toast(t('local_music_path_exists'))
    close()
  }

  /** 从候选列表里手动删除（持久化隐藏，下次打开不再出现，可恢复） */
  const handleHideCandidate = (path: string) => {
    hideCandidatePath(path)
    setPaths(prev => prev.filter(item => item.path !== path))
    setHiddenCount(getHiddenPaths().length)
  }

  const handleRestore = () => {
    restoreHiddenPaths()
    setHiddenCount(0)
    toast(t('local_music_paths_restored'))
    reload()
  }

  const handleBrowse = () => {
    close()
    setTimeout(() => {
      choosePathRef.current?.show({
        title: t('local_music_select_dir'),
        dirOnly: true,
      })
    }, 300)
  }

  /** SAF：仅 Android 11+ 需要；系统没有文档选择器时自动回退到内置目录浏览 */
  const handleSelectUsb = () => {
    void selectStorageFolder().then(path => {
      if (!path || isUnmounted.current) return
      addPath(path)
    }).catch(() => {
      // 车机 / 定制 ROM 常缺少 DocumentsUI，不能把用户留在一个点了没反应的按钮上
      if (isUnmounted.current) return
      toast(t('local_music_saf_fallback'), 'long')
      handleBrowse()
    })
  }

  const handleConfirm = async() => {
    const path = text.trim()
    if (!path) {
      close()
      return
    }
    const error = await validatePath(path)
    if (error) {
      const errorKey = error == 'invalid'
        ? 'local_music_path_invalid'
        : error == 'denied' ? 'local_music_path_denied' : 'local_music_path_empty'
      toast(t(errorKey), 'long')
      return
    }
    addPath(path)
  }

  return (
    <>
      <ConfirmAlert
        ref={confirmAlertRef}
        onConfirm={() => { void handleConfirm() }}
        confirmText={t('local_music_path_add_manual')}
        cancelText={t('cancel')}>
        <View style={styles.content} onStartShouldSetResponder={() => true}>
          <Text style={styles.title}>{t('local_music_path_title')}</Text>
          <Text size={11} style={styles.tip} color={theme['c-font-label']}>{t('local_music_path_saf_tip')}</Text>
          {safSupported
            ? <Button
                style={{ ...styles.primaryBtn, backgroundColor: theme['c-button-background'] }}
                onPress={handleSelectUsb}>
                <Text size={12} color={theme['c-button-font']}>{t('local_music_select_usb')}</Text>
              </Button>
            : null}
          <Button
            style={{ ...styles.primaryBtn, backgroundColor: theme['c-button-background'] }}
            onPress={handleBrowse}>
            <Text size={12} color={theme['c-button-font']}>{t('local_music_browse_dir')}</Text>
          </Button>

          <Text size={12} style={styles.section}>
            {t('local_music_candidate_paths')}{loading ? ' ...' : ''}
          </Text>
          {/* 列表独立滚动：路径多时不会溢出压住下面的输入框 */}
          <ScrollView
            style={styles.list}
            nestedScrollEnabled
            keyboardShouldPersistTaps={'always'}
            showsVerticalScrollIndicator>
            {paths.map(item => (
              <View key={item.path} style={{ ...styles.pathItem, borderBottomColor: theme['c-border-background'] }}>
                <TouchableOpacity style={styles.pathMain} onPress={() => { addPath(item.path) }}>
                  <Icon
                    name={item.kind == 'saf' ? 'sd-card' : 'add_folder'}
                    color={theme['c-primary-font']}
                    size={16}
                    style={styles.pathIcon} />
                  <View style={styles.pathInfo}>
                    {/* 不设 numberOfLines：长 content:// 路径自动换行，整条完整可见 */}
                    <Text size={11} style={styles.pathText}>{item.path}</Text>
                    <Text size={10} color={theme['c-font-label']}>{item.label}</Text>
                  </View>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.hideBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  onPress={() => { handleHideCandidate(item.path) }}>
                  <Icon name="close" size={13} color={theme['c-font-label']} />
                </TouchableOpacity>
              </View>
            ))}
            {!paths.length && !loading
              ? <Text size={11} color={theme['c-font-label']}>{t('local_music_no_candidate')}</Text>
              : null}
          </ScrollView>

          {hiddenCount > 0
            ? <Button
                style={{ ...styles.restoreBtn, backgroundColor: theme['c-button-background'] }}
                onPress={handleRestore}>
                <Text size={11} color={theme['c-button-font']}>
                  {t('local_music_restore_hidden', { num: hiddenCount })}
                </Text>
              </Button>
            : null}

          {/* 输入框固定高度，与列表彻底分离 */}
          <View style={{ ...styles.inputWrap, backgroundColor: theme['c-primary-input-background'] }}>
            <Input
              style={styles.input}
              placeholder={t('local_music_path_input')}
              value={text}
              onChangeText={setText}
              clearBtn />
          </View>
        </View>
      </ConfirmAlert>
      <ChoosePath ref={choosePathRef} onConfirm={addPath} />
    </>
  )
})

const styles = createStyle({
  content: {
    width: 300,
    maxWidth: '100%',
    // 内容按自然高度排布，超出部分交给 ConfirmAlert 外层 ScrollView 滚动，避免被压缩后与按钮重叠
    flexGrow: 0,
    flexShrink: 0,
  },
  title: {
    marginBottom: 6,
  },
  tip: {
    marginBottom: 10,
  },
  primaryBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
    marginBottom: 8,
  },
  restoreBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 4,
    marginBottom: 6,
  },
  section: {
    marginTop: 6,
    marginBottom: 4,
  },
  list: {
    maxHeight: 220,
    flexGrow: 0,
    flexShrink: 0,
    marginBottom: 8,
  },
  pathItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  pathMain: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flexGrow: 1,
    flexShrink: 1,
    gap: 8,
  },
  pathIcon: {
    marginTop: 2,
  },
  pathInfo: {
    flexShrink: 1,
    flexGrow: 1,
  },
  pathText: {
    flexShrink: 1,
  },
  hideBtn: {
    padding: 6,
  },
  inputWrap: {
    height: 40,
    flexGrow: 0,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 4,
    paddingLeft: 6,
    paddingRight: 6,
    marginTop: 4,
  },
  input: {
    flex: 1,
    height: 36,
    minWidth: 0,
  },
})
