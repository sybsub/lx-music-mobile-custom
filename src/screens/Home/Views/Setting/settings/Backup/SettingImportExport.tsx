import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import ChoosePath, { type ChoosePathType } from '@/components/common/ChoosePath'
import { LXM_FILE_EXT_RXP } from '@/config/constant'
import { log } from '@/utils/log'
import { toast } from '@/utils/tools'
import { exportSettingBackup, importSettingBackup } from './settingBackup'

export interface SettingImportExportType {
  import: () => void
  export: () => void
}

/** 设置数据（含自定义源）的导入 / 导出，与列表备份互相独立 */
export default forwardRef<SettingImportExportType, {}>((props, ref) => {
  const [visible, setVisible] = useState(false)
  const choosePathRef = useRef<ChoosePathType>(null)
  const actionRef = useRef<'import' | 'export'>('import')

  const show = (action: 'import' | 'export') => {
    actionRef.current = action
    const options = action == 'import'
      ? { title: global.i18n.t('setting_backup_part_import_setting_desc'), dirOnly: false, filter: LXM_FILE_EXT_RXP }
      : { title: global.i18n.t('setting_backup_part_export_setting_desc'), dirOnly: true, filter: LXM_FILE_EXT_RXP }
    if (visible) {
      choosePathRef.current?.show(options)
    } else {
      setVisible(true)
      requestAnimationFrame(() => { choosePathRef.current?.show(options) })
    }
  }

  useImperativeHandle(ref, () => ({
    import() { show('import') },
    export() { show('export') },
  }))

  const onConfirmPath = (path: string) => {
    if (actionRef.current == 'export') {
      void exportSettingBackup(path).then(() => {
        toast(global.i18n.t('lxm_setting_export_success'))
      }).catch((err: any) => {
        log.error('[settingBackup] export failed: ' + (err?.message ?? String(err)))
        toast(global.i18n.t('lxm_setting_export_failed'), 'long')
      })
    } else {
      void importSettingBackup(path).then(() => {
        toast(global.i18n.t('lxm_setting_import_success'))
      }).catch((err: any) => {
        const message = err?.message ?? String(err)
        log.error('[settingBackup] import failed: ' + message)
        toast(global.i18n.t(message == 'INVALID_SETTING_BACKUP'
          ? 'lxm_setting_import_invalid'
          : 'lxm_setting_import_failed'), 'long')
      })
    }
  }

  return visible ? <ChoosePath ref={choosePathRef} onConfirm={onConfirmPath} /> : null
})
