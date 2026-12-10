import { useState, useRef, forwardRef, useImperativeHandle } from 'react'
import List, { type ListType } from './List'

import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import { toast, TEMP_FILE_PATH, checkStoragePermissions, requestStoragePermission, confirmDialog } from '@/utils/tools'
import { useI18n } from '@/lang'
import { selectFile, selectFiles, hasMultiFileSelector, unlink, MULTI_IMPORT_TEMP_DIR } from '@/utils/fs'
import { useUnmounted } from '@/utils/hooks'
import settingState from '@/store/setting/state'
import { log } from '@/utils/log'
import { updateSetting } from '@/core/common'

export interface ReadOptions {
  title: string
  isPersist?: boolean
  dirOnly?: boolean
  filter?: string[]
  /** 是否允许一次选择多个文件（音源批量导入使用） */
  multi?: boolean
}
const initReadOptions = {}

interface ChoosePathProps {
  onConfirm: (path: string) => void
  /** 多选确认回调；isTemp 表示路径来自系统选择器的临时副本（用后可删除） */
  onConfirmMulti?: (paths: string[], isTemp: boolean) => void
}

export interface ChoosePathType {
  show: (options: ReadOptions) => void
}

export default forwardRef<ChoosePathType, ChoosePathProps>(({
  onConfirm = () => {},
  onConfirmMulti,
}: ChoosePathProps, ref) => {
  const t = useI18n()
  const listRef = useRef<ListType>(null)
  const confirmAlertRef = useRef<ConfirmAlertType>(null)
  const [deny, setDeny] = useState(false)
  const readOptions = useRef<ReadOptions>(initReadOptions as ReadOptions)
  const isUnmounted = useUnmounted()

  const isMulti = (options: ReadOptions) => !!options.multi && !options.dirOnly && !!onConfirmMulti

  const handleOpenExternalStorage = async(options: ReadOptions) => {
    return checkStoragePermissions().then(isGranted => {
      readOptions.current = options
      if (isGranted) {
        listRef.current?.show(options.title, '', options.dirOnly, options.filter, isMulti(options))
      } else {
        confirmAlertRef.current?.setVisible(true)
      }
    })
  }

  /** 系统文件选择器多选（需要 npm install 时打的原生补丁提供 openDocuments） */
  const handleSystemMultiSelect = (options: ReadOptions) => {
    void selectFiles({
      extTypes: options.filter,
      toPath: MULTI_IMPORT_TEMP_DIR,
    }).then(files => {
      if (isUnmounted.current) return
      const paths: string[] = []
      for (const file of files) {
        const filePath = file?.data
        if (!filePath) continue
        if (options.filter?.length && !options.filter.some(ext => filePath.toLowerCase().endsWith('.' + ext))) {
          void unlink(filePath).catch(() => {})
          continue
        }
        paths.push(filePath)
      }
      if (paths.length) onConfirmMulti!(paths, true)
      else toast(t('user_api_import_multi_empty_tip'), 'long')
    }).catch((err: any) => {
      if (isUnmounted.current) return
      log.warn('open documents failed: ' + (err?.message ?? String(err)))
      // 系统选择器不可用/失败时自动回退到内置文件浏览器多选，不阻断导入流程
      toast(t('storage_file_no_select_file_failed_tip'), 'long')
      void handleOpenExternalStorage(options)
    })
  }

  useImperativeHandle(ref, () => ({
    show(options) {
      const multi = isMulti(options)
      const useSystemSelector = !!settingState.setting['common.useSystemFileSelector'] && !options.dirOnly

      if (multi && useSystemSelector && hasMultiFileSelector()) {
        handleSystemMultiSelect(options)
        return
      }
      if (useSystemSelector && !multi) {
        void selectFile({
          extTypes: options.filter,
          toPath: TEMP_FILE_PATH,
        }).then((file) => {
          if (!file || isUnmounted.current) return
          if (options.filter && !options.filter.some(ext => file.data.toLowerCase().endsWith('.' + ext))) {
            toast(t('storage_file_no_match'), 'long')
            void unlink(file.data)
            return
          }
          onConfirm(file.data)
        }).catch(err => {
          if (isUnmounted.current) return
          log.warn('open document failed: ' + err.message)
          void confirmDialog({
            message: t('storage_file_no_select_file_failed_tip'),
            bgClose: false,
          }).then((confirm) => {
            if (!confirm) {
              toast(t('disagree_tip'), 'long')
              return
            }
            updateSetting({ 'common.useSystemFileSelector': false })
            void handleOpenExternalStorage(options)
          })
        })
      } else {
        // 内置文件浏览器：multi=true 时显示勾选框，在所有 Android 版本上都可用
        void handleOpenExternalStorage(options)
      }
    },
  }))

  const handleTipsCancel = () => {
    toast(t('disagree_tip'), 'long')
  }
  const handleTipsConfirm = () => {
    confirmAlertRef.current?.setVisible(false)
    void requestStoragePermission().then(result => {
      setDeny(result == null)
      if (result) {
        const options = readOptions.current
        listRef.current?.show(options.title, '', options.dirOnly, options.filter, isMulti(options))
      } else {
        toast(t('storage_permission_tip_disagree'), 'long')
      }
    })
  }
  const onPathConfirm = (path: string) => {
    listRef.current?.hide()
    onConfirm(path)
  }
  const onMultiPathConfirm = (paths: string[]) => {
    listRef.current?.hide()
    // 内置文件浏览器返回的是用户真实文件路径，不能删除
    onConfirmMulti?.(paths, false)
  }

  return (
    <>
      <List ref={listRef} onConfirm={onPathConfirm} onConfirmMulti={onConfirmMulti ? onMultiPathConfirm : undefined} />
      <ConfirmAlert
        ref={confirmAlertRef}
        onCancel={handleTipsCancel}
        onConfirm={handleTipsConfirm}
        bgHide={false}
        closeBtn={false}
        showConfirm={!deny}
        cancelText={t('disagree')}
        confirmText={t('agree')}
        text={t(deny ? 'storage_permission_tip_disagree_ask_again' : 'storage_permission_tip_request')} />
    </>
  )
})
