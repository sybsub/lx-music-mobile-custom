import { useEffect } from 'react'
import { useHorizontalMode } from '@/utils/hooks'
import PageContent from '@/components/PageContent'
import { setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import Vertical from './Vertical'
import Horizontal from './Horizontal'
import { navigations } from '@/navigation'
import settingState from '@/store/setting/state'
import MusicDownloadModal from '@/components/MusicDownloadModal'
import MusicBatchDownloadModal from '@/components/MusicBatchDownloadModal'
import MusicMultiListAddModal from '@/components/MusicMultiListAddModal'
import ThemeEditorModal from '@/components/ThemeEditorModal'


interface Props {
  componentId: string
}


export default ({ componentId }: Props) => {
  const isHorizontalMode = useHorizontalMode()
  useEffect(() => {
    setComponentId(COMPONENT_IDS.home, componentId)
    // eslint-disable-next-line react-hooks/exhaustive-deps

    if (settingState.setting['player.startupPushPlayDetailScreen']) {
      navigations.pushPlayDetailScreen(componentId, true)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <PageContent>
      {
        isHorizontalMode
          ? <Horizontal />
          : <Vertical />
      }
      {/* 全局单例：任意在线歌曲菜单的「下载」都会唤起它 */}
      <MusicDownloadModal />
      {/* 全局单例：在线列表多选后的「批量下载」 */}
      <MusicBatchDownloadModal />
      {/* 全局单例：在线列表多选后批量添加到多个我的列表 */}
      <MusicMultiListAddModal />
      {/* 全局单例：自定义主题的新增 / 编辑 */}
      <ThemeEditorModal />
    </PageContent>
  )
}
