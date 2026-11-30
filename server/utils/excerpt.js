/**
 * 搜索命中片段
 *
 * 搜索接口只返回标题与摘要，当关键词只出现在正文时，结果卡片无法解释
 * 「为什么这条会被搜出来」。这里把正文压成一段纯文本，并让命中点居中。
 *
 * 约束：
 *   · 纯函数，不读数据库、不依赖运行环境，便于单测；
 *   · 只做足以保证可读性的最小 Markdown 清洗，不做完整语法解析；
 *   · 不做 HTML 转义——片段最终由 Vue 模板以文本节点渲染，不经 v-html。
 */

const DEFAULT_LENGTH = 80
const ELLIPSIS = '…'

function stripMarkdown(source) {
  return String(source || '')
    .replace(/```[\s\S]*?```/g, ' ') // 围栏代码块
    .replace(/`[^`\n]*`/g, ' ') // 行内代码
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ') // 图片
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // 链接保留文字
    .replace(/<[^>]+>/g, ' ') // 内联 HTML
    .replace(/^#{1,6}\s+/gm, '') // 标题标记
    .replace(/^>\s?/gm, '') // 引用
    .replace(/^\s*[-+*]\s+/gm, '') // 列表
    .replace(/^\s*(-{3,}|\*{3,}|_{3,})\s*$/gm, ' ') // 分隔线
    .replace(/\*{1,3}|~~/g, '') // 强调（*）与删除线（~~）
    .replace(/(?<![\p{L}\p{N}_])_{1,3}(?!_)|(?<!_)_{1,3}(?![\p{L}\p{N}_])/gu, '') // 强调（_），保留词内下划线
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * @param {string} content 文章正文（Markdown）
 * @param {string} keyword 搜索关键词
 * @param {number} [length] 片段目标长度
 * @returns {string|null} 命中片段；正文为空时返回 null
 */
function buildExcerpt(content, keyword, length = DEFAULT_LENGTH) {
  const text = stripMarkdown(content)
  if (!text) return null

  const term = String(keyword || '').trim()
  if (!term) return text.slice(0, length)

  const index = text.toLowerCase().indexOf(term.toLowerCase())
  if (index === -1) {
    // 关键词未能定位（例如大小写折叠之外的差异）：退回开头，不编造「命中」
    return text.length > length ? text.slice(0, length) + ELLIPSIS : text
  }

  const half = Math.floor(length / 2)
  let start = Math.max(0, index - half)
  const end = Math.min(text.length, start + length)
  // 靠近结尾时窗口左移，保证片段长度尽量占满
  start = Math.max(0, end - length)

  const slice = text.slice(start, end).trim()
  return (start > 0 ? ELLIPSIS : '') + slice + (end < text.length ? ELLIPSIS : '')
}

module.exports = { buildExcerpt, stripMarkdown, DEFAULT_LENGTH }
