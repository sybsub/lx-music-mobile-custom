import settingState from '@/store/setting/state'

/**
 * 低配兼容开关的冷启动快照。
 *
 * 这两个开关控制的是图片解码方式与列表 cell 的 GPU 离屏层。一旦图片已按某种方式
 * 解码并进入 Fresco 缓存，运行中切换会让新旧行为混用：部分图片仍是全尺寸 bitmap，
 * 部分则已降采样，可能出现显示不一致或显存反弹。因此运行时切换只写入设置，
 * 行为在应用启动时锁定一次，重启后才真正变化。
 */
export interface CompatSnapshot {
  /** 歌单广场封面去圆角/去阴影 */
  flatCoverCell: boolean
  /** 全局封面降采样解码 */
  resizeCover: boolean
}

let snapshot: CompatSnapshot | null = null

/** 应用初始化阶段调用一次，用持久化后的设置覆盖快照 */
export const freezeCompat = (setting: LX.AppSetting): CompatSnapshot => {
  snapshot = {
    flatCoverCell: setting['compat.flatCoverCell'],
    resizeCover: setting['compat.resizeCover'],
  }
  return snapshot
}

/**
 * 读取快照。正常流程下 initSetting 会先调用 freezeCompat；
 * 这里保留兜底，避免初始化前若有组件提前渲染时取到 undefined。
 */
export const getCompat = (): CompatSnapshot => {
  if (!snapshot) {
    snapshot = {
      flatCoverCell: settingState.setting['compat.flatCoverCell'],
      resizeCover: settingState.setting['compat.resizeCover'],
    }
  }
  return snapshot
}
