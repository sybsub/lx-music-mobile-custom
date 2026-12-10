import ChoosePath, { type ChoosePathType } from '@/components/common/ChoosePath'
import { USER_API_SOURCE_FILE_EXT_RXP } from '@/config/constant'
import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { handleImportLocalFile, handleImportLocalFiles } from './action'

export interface SelectInfo {
  action: 'import'
}
const initSelectInfo = {}

export interface ScriptImportExportType {
  import: () => void
}

const getImportOptions = () => ({
  title: global.i18n.t('user_api_import_desc'),
  dirOnly: false,
  filter: USER_API_SOURCE_FILE_EXT_RXP,
  multi: true,
})

export default forwardRef<ScriptImportExportType, {}>((props, ref) => {
  const [visible, setVisible] = useState(false)
  const choosePathRef = useRef<ChoosePathType>(null)
  const selectInfoRef = useRef<SelectInfo>((initSelectInfo as SelectInfo))

  useImperativeHandle(ref, () => ({
    import() {
      selectInfoRef.current = {
        action: 'import',
      }
      if (visible) {
        choosePathRef.current?.show(getImportOptions())
      } else {
        setVisible(true)
        requestAnimationFrame(() => {
          choosePathRef.current?.show(getImportOptions())
        })
      }
    },
  }))

  const onConfirmPath = (path: string) => {
    switch (selectInfoRef.current.action) {
      case 'import':
        handleImportLocalFile(path)
        break
    }
  }
  const onConfirmMultiPath = (paths: string[], isTemp: boolean) => {
    switch (selectInfoRef.current.action) {
      case 'import':
        void handleImportLocalFiles(paths, isTemp)
        break
    }
  }

  return (
    visible
      ? <ChoosePath ref={choosePathRef} onConfirm={onConfirmPath} onConfirmMulti={onConfirmMultiPath} />
      : null
  )
})
