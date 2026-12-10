import { useMemo, useRef } from 'react'

import DorpDownMenu, { type DorpDownMenuProps as _DorpDownMenuProps } from '@/components/common/DorpDownMenu'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import ScriptImportExport, { type ScriptImportExportType } from './ScriptImportExport'
import ScriptImportOnline, { type ScriptImportOnlineType } from './ScriptImportOnline'
import ScriptImportBulk, { type ScriptImportBulkType } from './ScriptImportBulk'
import { state } from '@/store/userApi'
import { tipDialog } from '@/utils/tools'
import { scaleSizeW } from '@/utils/pixelRatio'

import { useTheme } from '@/store/theme/hook'
import { USER_API_MAX_COUNT } from './action'

interface BtnProps {
  btnStyle?: _DorpDownMenuProps<any[]>['btnStyle']
}


export default ({ btnStyle }: BtnProps) => {
  const t = useI18n()
  const theme = useTheme()
  const scriptImportExportRef = useRef<ScriptImportExportType>(null)
  const scriptImportOnlineRef = useRef<ScriptImportOnlineType>(null)
  const scriptImportBulkRef = useRef<ScriptImportBulkType>(null)
  // 菜单默认宽度跟随「导入」按钮（约两个字宽），长文案会被 numberOfLines={1}
  // 截断成「本地文...」。按最长项（中文 7 字 / 英文 18 字符）给足宽度，
  // 不用 useMemo 缓存，保证切换全局字号后菜单宽度同步更新
  const menuWidth = scaleSizeW(180)
  const importTypes = useMemo(() => {
    return [
      { action: 'local', label: t('user_api_btn_import_local') },
      { action: 'folder', label: t('user_api_btn_import_folder') },
      { action: 'online', label: t('user_api_btn_import_online') },
    ] as const
  }, [t])

  type DorpDownMenuProps = _DorpDownMenuProps<typeof importTypes>

  const handleAction: DorpDownMenuProps['onPress'] = ({ action }) => {
    if (state.list.length >= USER_API_MAX_COUNT) {
      void tipDialog({
        message: t('user_api_max_tip'),
        btnText: t('ok'),
      })
      return
    }

    switch (action) {
      case 'local':
        scriptImportExportRef.current?.import()
        break
      case 'folder':
        scriptImportBulkRef.current?.importFolder()
        break
      default:
        scriptImportOnlineRef.current?.show()
        break
    }
  }


  return (
    <DorpDownMenu
      btnStyle={btnStyle}
      menus={importTypes}
      menuWidth={menuWidth}
      center
      onPress={handleAction}
    >
      <Text size={14} color={theme['c-button-font']}>{t('user_api_btn_import')}</Text>
      <ScriptImportExport ref={scriptImportExportRef} />
      <ScriptImportBulk ref={scriptImportBulkRef} />
      <ScriptImportOnline ref={scriptImportOnlineRef} />
    </DorpDownMenu>
  )
}
