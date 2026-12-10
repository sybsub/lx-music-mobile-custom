import { forwardRef, useImperativeHandle, useRef, useState, useCallback } from 'react'
import { View, ScrollView, TouchableOpacity } from 'react-native'

import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import ChoosePath, { type ChoosePathType } from '@/components/common/ChoosePath'
import Input from '@/components/common/Input'
import Text from '@/components/common/Text'
import Button from '@/components/common/Button'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import { discoverStoragePaths, type StoragePath } from '@/core/localMusic'
import {
  DOWNLOAD_DIR,
  getDownloadDir,
  setDownloadDir,
  validateDownloadDir,
} from '@/core/download'

export interface DownloadPathModalType {
  show: () => void
}

/** 下载目标必须是真实文件路径：SAF 的 content:// 无法被 RNFS 直接写入 */
const toWritablePath = (path: string) => path.startsWith('content://') ? '' : path

export default forwardRef<DownloadPathModalType, {}>((props, ref) => {
  const t = useI18n()
  const theme = useTheme()
  const confirmAlertRef = useRef<ConfirmAlertType>(null)
  const choosePathRef = useRef<ChoosePathType>(null)
  const [text, setText] = useState('')
  const [current, setCurrent] = useState(getDownloadDir())
  const [paths, setPaths] = useState<StoragePath[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(() => {
    setLoading(true)
    void discoverStoragePaths()
      .then(list => { setPaths(list.filter(item => toWritablePath(item.path))) })
      .catch(() => { setPaths([]) })
      .finally(() => { setLoading(false) })
  }, [])

  useImperativeHandle(ref, () => ({
    show() {
      setText('')
      setCurrent(getDownloadDir())
      confirmAlertRef.current?.setVisible(true)
      reload()
    },
  }))

  const apply = async(path: string) => {
    const dir = toWritablePath(path.trim())
    if (!dir) {
      toast(t('download_path_invalid'), 'long')
      return
    }
    setBusy(true)
    const ok = await validateDownloadDir(dir)
    setBusy(false)
    if (!ok) {
      toast(t('download_path_invalid'), 'long')
      return
    }
    setDownloadDir(dir)
    setCurrent(dir)
    toast(t('download_path_saved'))
    confirmAlertRef.current?.setVisible(false)
  }

  const handleBrowse = () => {
    confirmAlertRef.current?.setVisible(false)
    // 等目录选择弹窗关闭动画结束再打开内置文件浏览器
    setTimeout(() => {
      choosePathRef.current?.show({ title: t('download_path_browse'), dirOnly: true })
    }, 300)
  }

  return (
    <>
      <ConfirmAlert
        ref={confirmAlertRef}
        title={t('download_path_setting')}
        confirmText={t('download_path_apply')}
        bgHide={false}
        disabledConfirm={busy}
        onConfirm={() => { void apply(text) }}>
        <View style={styles.content} onStartShouldSetResponder={() => true}>
          <Text size={11} color={theme['c-font-label']}>{t('download_path_current')}</Text>
          {/* 长路径完整换行展示，不与下面的输入区重叠 */}
          <Text size={11} style={styles.current}>{current}</Text>

          <View style={styles.btnRow}>
            <Button
              style={{ ...styles.actionBtn, backgroundColor: theme['c-button-background'] }}
              onPress={() => { void apply(DOWNLOAD_DIR) }}>
              <Text size={11} color={theme['c-button-font']}>{t('download_path_default')}</Text>
            </Button>
            <Button
              style={{ ...styles.actionBtn, backgroundColor: theme['c-button-background'] }}
              onPress={handleBrowse}>
              <Text size={11} color={theme['c-button-font']}>{t('download_path_browse')}</Text>
            </Button>
          </View>

          <Text size={12} style={styles.section}>
            {t('download_path_candidates')}{loading ? ' ...' : ''}
          </Text>
          <ScrollView
            style={styles.list}
            nestedScrollEnabled
            keyboardShouldPersistTaps={'always'}
            showsVerticalScrollIndicator>
            {paths.map(item => (
              <TouchableOpacity
                key={item.path}
                style={{ ...styles.pathItem, borderBottomColor: theme['c-border-background'] }}
                onPress={() => { void apply(item.path) }}>
                <Icon name="add_folder" color={theme['c-primary-font']} size={16} style={styles.pathIcon} />
                <View style={styles.pathInfo}>
                  <Text size={11} style={styles.pathText}>{item.path}</Text>
                  <Text size={10} color={theme['c-font-label']}>{item.label}</Text>
                </View>
              </TouchableOpacity>
            ))}
            {!paths.length && !loading
              ? <Text size={11} color={theme['c-font-label']}>{DOWNLOAD_DIR}</Text>
              : null}
          </ScrollView>

          <View style={{ ...styles.inputWrap, backgroundColor: theme['c-primary-input-background'] }}>
            <Input
              style={styles.input}
              placeholder={t('download_path_input_placeholder')}
              value={text}
              onChangeText={setText}
              clearBtn />
          </View>
        </View>
      </ConfirmAlert>
      <ChoosePath ref={choosePathRef} onConfirm={path => { void apply(path) }} />
    </>
  )
})

const styles = createStyle({
  content: {
    width: 300,
    maxWidth: '100%',
    flexGrow: 0,
    flexShrink: 0,
  },
  current: {
    marginTop: 4,
    marginBottom: 10,
  },
  btnRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  actionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
    marginRight: 8,
  },
  section: {
    marginTop: 4,
    marginBottom: 4,
  },
  list: {
    maxHeight: 210,
    flexGrow: 0,
    flexShrink: 0,
    marginBottom: 8,
  },
  pathItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 6,
    paddingBottom: 6,
    borderBottomWidth: 1,
  },
  pathIcon: {
    marginRight: 8,
  },
  pathInfo: {
    flex: 1,
    minWidth: 0,
  },
  pathText: {
    flexWrap: 'wrap',
  },
  inputWrap: {
    borderRadius: 3,
    paddingRight: 4,
  },
  input: {
    fontSize: 12,
  },
})
