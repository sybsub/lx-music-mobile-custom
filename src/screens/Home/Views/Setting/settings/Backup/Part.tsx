import { memo, useRef } from 'react'
import { StyleSheet, View } from 'react-native'

import SubTitle from '../../components/SubTitle'
import Button from '../../components/Button'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { scaleSizeH } from '@/utils/pixelRatio'
import ListImportExport, { type ListImportExportType } from './ListImportExport'
import SettingImportExport, { type SettingImportExportType } from './SettingImportExport'


export default memo(() => {
  const t = useI18n()
  const listImportExportRef = useRef<ListImportExportType>(null)
  const settingImportExportRef = useRef<SettingImportExportType>(null)
  const myListImportExportRef = useRef<ListImportExportType>(null)

  return (
    <>
      <SubTitle title={t('setting_backup_part')}>
        <View style={styles.list}>
          <Button onPress={() => listImportExportRef.current?.import()}>{t('setting_backup_part_import_list')}</Button>
          <Button onPress={() => listImportExportRef.current?.export()}>{t('setting_backup_part_export_list')}</Button>
        </View>
      </SubTitle>
      <SubTitle title={t('lxm_backup_setting_title')}>
        <Text size={11} style={styles.desc}>{t('lxm_backup_setting_include')}</Text>
        <View style={styles.list}>
          <Button onPress={() => settingImportExportRef.current?.import()}>{t('setting_backup_part_import_setting')}</Button>
          <Button onPress={() => settingImportExportRef.current?.export()}>{t('setting_backup_part_export_setting')}</Button>
        </View>
        <View style={[styles.list, styles.listWithGap]}>
          <Button onPress={() => myListImportExportRef.current?.import()}>{t('lxm_backup_import_my_list')}</Button>
          <Button onPress={() => myListImportExportRef.current?.export()}>{t('lxm_backup_export_my_list')}</Button>
        </View>
      </SubTitle>
      <ListImportExport ref={listImportExportRef} />
      <SettingImportExport ref={settingImportExportRef} />
      <ListImportExport ref={myListImportExportRef} />
    </>
  )
})

const styles = StyleSheet.create({
  list: {
    flexDirection: 'row',
  },
  // 「导入/导出我的列表数据」与上方设置按钮之间留出分组间距
  listWithGap: {
    marginTop: scaleSizeH(12),
  },
  desc: {
    marginBottom: 4,
    flexWrap: 'wrap',
  },
})
