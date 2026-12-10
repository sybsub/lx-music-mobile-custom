/**
 * 列表名长度限制。
 * 手输入口（新建 / 重命名 / 添加到列表时新建）统一为最多 15 个字，
 * 避免列表名过长把「所有列表」里的名称挤成省略号。
 * 备份 / 同步导入的历史列表名不走这个限制，避免改动已有数据。
 */
export const MAX_LIST_NAME_LENGTH = 15

export const limitListName = (name: string) => {
  const text = name.trim()
  return text.length > MAX_LIST_NAME_LENGTH ? text.slice(0, MAX_LIST_NAME_LENGTH) : text
}
