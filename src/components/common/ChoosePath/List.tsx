import { useEffect, useState, useRef, forwardRef, useImperativeHandle } from 'react'
import { View } from 'react-native'
import { externalStorageDirectoryPath, readDir } from '@/utils/fs'
import { createStyle, toast } from '@/utils/tools'
import Modal, { type ModalType } from '@/components/common/Modal'

import Header from './components/Header'
import Main from './components/Main'
import Footer from './components/Footer'
import { sizeFormate } from '@/utils'
import { useTheme } from '@/store/theme/hook'
import { type PathItem } from './components/ListItem'

// 目录缓存加上限：反复浏览目录时不再无限占用内存（低内存设备尤其重要）
const MAX_CACHE = 24
const MAX_DIR_ENTRIES = 3000
const parentDirInfo = new Map<string, string>()
const caches = new Map<string, PathItem[]>()

const trimCache = () => {
  if (caches.size > MAX_CACHE) caches.clear()
  if (parentDirInfo.size > MAX_CACHE * 4) parentDirInfo.clear()
}

const handleReadDir = async(path: string, dirOnly: boolean, filter?: string[], isRefresh = false) => {
  let filterRxp = filter?.length ? new RegExp(`\\.(${filter.join('|')})$`, 'i') : null
  const cacheKey = `${path}_${dirOnly ? 'true' : 'false'}_${filter ? filter.toString() : 'null'}`
  if (!isRefresh && caches.has(cacheKey)) return caches.get(cacheKey)!
  return readDir(path).then(paths => {
    // 单层上限保护，避免超大目录一次性把结果数组和 FlatList 撑爆
    const entries = Array.isArray(paths) ? paths.slice(0, MAX_DIR_ENTRIES) : []
    let list = [] as PathItem[]
    for (const item of entries) {
      if (filterRxp != null && item.isFile && !filterRxp.test(item.name)) continue

      const isDirectory = item.isDirectory
      if (dirOnly) {
        list.push({
          name: item.name,
          path: item.path,
          mtime: new Date(item.lastModified),
          size: item.size,
          isDir: isDirectory,
          sizeText: isDirectory ? '' : sizeFormate(item.size ?? 0),
          disabled: item.isFile,
        })
      } else {
        list.push({
          name: item.name,
          path: item.path,
          mtime: new Date(item.lastModified),
          size: item.size,
          isDir: isDirectory,
          sizeText: isDirectory ? '' : sizeFormate(item.size ?? 0),
        })
      }
    }

    list.sort((a, b) => a.name.charCodeAt(0) - b.name.charCodeAt(0))
    let fileList = [] as PathItem[]
    list = [...list.filter(i => {
      if (i.isDir) return true
      else {
        fileList.push(i)
        return false
      }
    }), ...fileList]
    trimCache()
    caches.set(cacheKey, list)
    return list
  })
}

interface ReadOptions {
  title: string
  dirOnly: boolean
  filter?: string[]
  multi: boolean
}
const initReadOptions = {}
export interface ListProps {
  onConfirm: (path: string) => void
  onConfirmMulti?: (paths: string[]) => void
  onHide?: () => void
}

export interface ListType {
  show: (title: string, dir?: string, dirOnly?: boolean, filter?: string[], multi?: boolean) => void
  hide: () => void
}

export default forwardRef<ListType, ListProps>(({
  onConfirm,
  onConfirmMulti,
  onHide = () => {},
}: ListProps, ref) => {
  const [path, setPath] = useState('')
  const [list, setList] = useState<PathItem[]>([])
  const [selectedPaths, setSelectedPaths] = useState<string[]>([])
  const isUnmountedRef = useRef(true)
  const readOptions = useRef<ReadOptions>(initReadOptions as ReadOptions)
  const [isReading, setIsReading] = useState(false)
  const modalRef = useRef<ModalType>(null)
  const theme = useTheme()

  useImperativeHandle(ref, () => ({
    show(title, dir = '', dirOnly = false, filter, multi = false) {
      readOptions.current = {
        title,
        dirOnly,
        filter,
        multi,
      }
      setSelectedPaths([])
      modalRef.current?.setVisible(true)
      if (dir) void readDir(dir, dirOnly, filter)
      else void readDir(externalStorageDirectoryPath, dirOnly, filter)
    },
    hide() {
      modalRef.current?.setVisible(false)
    },
  }))

  useEffect(() => {
    isUnmountedRef.current = false
    return () => {
      isUnmountedRef.current = true
    }
  }, [])

  const readDir = async(newPath: string, dirOnly: boolean, filter?: string[], isRefresh?: boolean, isOpen?: boolean): Promise<PathItem[]> => {
    if (isReading) return []
    setIsReading(true)
    return handleReadDir(newPath, dirOnly, filter, isRefresh).then(list => {
      if (isUnmountedRef.current) return []
      if (!isOpen && newPath != path && newPath.startsWith(path)) parentDirInfo.set(newPath, path)
      setList(list)
      setPath(newPath)
      return list
    }).catch((err: any) => {
      toast(`Read dir error: ${err?.message ?? String(err)}`, 'long')
      return []
    }).finally(() => {
      setIsReading(false)
    })
  }

  const onSetPath = (pathInfo: PathItem) => {
    if (pathInfo.isDir) {
      void readDir(pathInfo.path, readOptions.current.dirOnly, readOptions.current.filter)
      return
    }
    if (readOptions.current.multi) {
      // 多选模式下点击文件切换勾选状态，可跨目录累积选择
      setSelectedPaths(prev => prev.includes(pathInfo.path)
        ? prev.filter(p => p !== pathInfo.path)
        : [...prev, pathInfo.path])
    } else {
      onConfirm(pathInfo.path)
    }
  }
  const handleConfirm = () => {
    if (!path) return
    onConfirm(path)
  }
  const handleConfirmMulti = () => {
    if (!selectedPaths.length) {
      toast(global.i18n.t('user_api_import_multi_empty_tip'), 'long')
      return
    }
    onConfirmMulti?.(selectedPaths)
  }

  const toParentDir = () => {
    const parentPath = parentDirInfo.get(path)
    if (parentPath) {
      void readDir(parentPath, readOptions.current.dirOnly, readOptions.current.filter)
    } else {
      toast('Permission denied')
    }
  }

  const handleHide = () => {
    modalRef.current?.setVisible(false)
    onHide()
  }

  const multi = readOptions.current.multi && !!onConfirmMulti

  return (
    <Modal ref={modalRef} bgHide={false} statusBarPadding={false}>
      <View style={{ ...styles.container, backgroundColor: theme['c-content-background'] }}>
        <Header
          onRefreshDir={async(path) => readDir(path, readOptions.current.dirOnly, readOptions.current.filter, true)}
          onOpenDir={async(path) => readDir(path, readOptions.current.dirOnly, readOptions.current.filter, false, true)}
          title={readOptions.current.title}
          path={path} />
        <Main
          list={list}
          toParentDir={toParentDir}
          onSetPath={onSetPath}
          loading={isReading}
          multi={multi}
          selectedPaths={selectedPaths} />
        <Footer
          onConfirm={handleConfirm}
          onConfirmMulti={handleConfirmMulti}
          onHide={handleHide}
          dirOnly={readOptions.current.dirOnly}
          multi={multi}
          selectedCount={selectedPaths.length} />
      </View>
    </Modal>
  )
})


const styles = createStyle({
  container: {
    flex: 1,
  },
})
