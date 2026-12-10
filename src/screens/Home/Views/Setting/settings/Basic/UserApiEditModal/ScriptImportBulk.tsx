import { forwardRef, useImperativeHandle, useRef, useState } from 'react'

import ChoosePath, { type ChoosePathType } from '@/components/common/ChoosePath'
import { handleImportFolder } from './action'

export interface ScriptImportBulkType {
  importFolder: () => void
}

/** 本地文件夹批量导入：递归扫描目录内所有音源 */
export default forwardRef<ScriptImportBulkType, {}>((props, ref) => {
  const [visible, setVisible] = useState(false)
  const choosePathRef = useRef<ChoosePathType>(null)

  const show = () => {
    const options = { title: global.i18n.t('user_api_import_folder_desc'), dirOnly: true }
    if (visible) choosePathRef.current?.show(options)
    else {
      setVisible(true)
      requestAnimationFrame(() => { choosePathRef.current?.show(options) })
    }
  }

  useImperativeHandle(ref, () => ({
    importFolder() { show() },
  }))

  return visible
    ? <ChoosePath ref={choosePathRef} onConfirm={path => { void handleImportFolder(path) }} />
    : null
})
