import { scaleSizeW, setSpText } from '@/utils/pixelRatio'

/**
 * 比例数字字体里 '0'/'8' 比 '1' 明显宽（实测 500 会比 497 宽到被截断）。
 * 按最宽数字取 0.68em，再对可用宽度打 0.9 折扣留渲染余量，
 * 保证同位数里任意组合都能单行显示，而不是刚好卡在边界上。
 */
const DIGIT_WIDTH_RATIO = 0.68
const SAFE_WIDTH_RATIO = 0.9
/** 缩到再小就看不清了，兜底 */
const MIN_FONT_SIZE = 5

/**
 * 按「位数」统一计算歌曲序号的字号，保证单行显示且同位数尺寸一致。
 *
 * 背景：序号容器宽度是样式里写死的 dp（经 scaleSizeW 缩放），而字号会随
 * 设置里的全局字体大小放大（setSpText 乘 global.lx.fontSize）。大字体下
 * 三、四位数容易挤出一行，出现「320 换行、321 不换行」这类同位数不一致。
 *
 * 做法：以该位数下最宽的数字串估算所需宽度，从基准字号往下取能单行放下的
 * 最大字号；因为只依赖位数，同一位数的所有数字必然得到完全相同的值。
 * 返回值直接传给公共 Text 的 size（它内部会再做一次 setSpText）。
 *
 * @param serial 序号（从 1 开始）
 * @param baseSize 原始设计字号
 * @param width 序号容器样式里的 width 原始值
 * @param horizontalPadding 容器左右 padding 的原始值之和
 */
export const getSerialFontSize = (
  serial: number,
  baseSize: number,
  width: number,
  horizontalPadding = 0,
): number => {
  const digits = String(Math.max(1, Math.trunc(serial))).length
  // 用 100 作样本降低 getTextSize 内部 Math.floor 的误差
  const unit = setSpText(100) / 100
  if (!(unit > 0)) return baseSize
  const available = scaleSizeW(Math.max(1, width - horizontalPadding)) * SAFE_WIDTH_RATIO
  const maxSize = available / (digits * DIGIT_WIDTH_RATIO * unit)
  const size = Math.min(baseSize, maxSize)
  return Math.max(MIN_FONT_SIZE, Math.floor(size * 10) / 10)
}
