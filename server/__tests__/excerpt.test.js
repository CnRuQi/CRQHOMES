import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const { buildExcerpt, stripMarkdown } = require('../utils/excerpt')

describe('stripMarkdown', () => {
  it('清掉代码块、行内代码、图片与 HTML，但保留链接文字', () => {
    const source = [
      '# 标题',
      '',
      '```js',
      'const secret = 1',
      '```',
      '正文前 `inline` 正文后',
      '![封面](https://example.com/a.png)',
      '[链接文字](https://example.com/b)',
      '<span>标签</span>',
      '---',
      '分隔线之后的正文',
    ].join('\n')

    const text = stripMarkdown(source)
    expect(text).not.toContain('```')
    expect(text).not.toContain('const secret')
    expect(text).not.toContain('inline')
    expect(text).not.toContain('![')
    expect(text).not.toContain('<span>')
    expect(text).not.toContain('---')
    expect(text).toContain('标题')
    expect(text).toContain('正文前')
    expect(text).toContain('链接文字')
    expect(text).toContain('分隔线之后的正文')
  })

  it('剥离边界强调标记但保留词内下划线与单波浪号', () => {
    const source =
      '这是 **加粗**、*斜体*、~~删除线~~、_italic_、__SITE_TIMEZONE__，以及 _重点_。还有 XYZZY_BODY_NEEDLE_2026、foo__bar、模块_名称 与 ~50ms。'
    const text = stripMarkdown(source)

    expect(text).toContain('加粗')
    expect(text).toContain('斜体')
    expect(text).toContain('删除线')
    expect(text).toContain('italic')
    expect(text).toContain('SITE_TIMEZONE')
    expect(text).toContain('重点')
    expect(text).toContain('XYZZY_BODY_NEEDLE_2026')
    expect(text).toContain('foo__bar')
    expect(text).toContain('模块_名称')
    expect(text).toContain('~50ms')
    expect(text).not.toContain('**')
    expect(text).not.toContain('~~')
    expect(text).not.toContain('_italic_')
    expect(text).not.toContain('__SITE_TIMEZONE__')
    expect(text).not.toContain('_重点_')
  })
})

describe('buildExcerpt', () => {
  it('正文为空时返回 null', () => {
    expect(buildExcerpt('', '关键词')).toBeNull()
    expect(buildExcerpt('   \n  ', '关键词')).toBeNull()
  })

  it('把命中点放在片段中部，两侧补省略号', () => {
    const content = '前十字符占据位置'.repeat(4) + '这里是目标关键词' + '后续内容继续延伸'.repeat(4)
    const excerpt = buildExcerpt(content, '目标关键词', 40)

    expect(excerpt).toContain('目标关键词')
    expect(excerpt.startsWith('…')).toBe(true)
    expect(excerpt.endsWith('…')).toBe(true)
    // 片段长度控制在目标长度附近（含两个省略号允许 +2）
    expect(excerpt.length).toBeLessThanOrEqual(42)
  })

  it('命中在开头时不加前省略号，命中在结尾时不加后省略号', () => {
    const atStart = '目标关键词' + '后面的内容'.repeat(20)
    const startExcerpt = buildExcerpt(atStart, '目标关键词', 40)
    expect(startExcerpt.startsWith('…')).toBe(false)
    expect(startExcerpt.endsWith('…')).toBe(true)

    const atEnd = '前面的内容'.repeat(20) + '目标关键词'
    const endExcerpt = buildExcerpt(atEnd, '目标关键词', 40)
    expect(endExcerpt.startsWith('…')).toBe(true)
    expect(endExcerpt.endsWith('…')).toBe(false)
  })

  it('英文关键词大小写不敏感，且保留原文大小写', () => {
    const content =
      'Intro text ' + 'filler '.repeat(12) + 'Love Letter is here ' + 'tail '.repeat(12)
    const excerpt = buildExcerpt(content, 'love letter', 40)
    expect(excerpt).toContain('Love Letter')
  })

  it('关键词未出现在正文时退回开头，不编造命中', () => {
    const content = '这是一段完全无关的正文内容'
    const excerpt = buildExcerpt(content, '不存在的词', 10)
    expect(excerpt.startsWith('这是一段')).toBe(true)
    expect(excerpt.endsWith('…')).toBe(true)
  })

  it('正文短于目标长度时整段返回，不加省略号', () => {
    const excerpt = buildExcerpt('短正文', '正文', 80)
    expect(excerpt).toBe('短正文')
  })

  it('正文中含下划线的标识符关键词能准确定位并完整保留，便于前端高亮', () => {
    const content =
      '前导段落内容占据足够长度。'.repeat(6) +
      '核心配置项为 XYZZY_BODY_NEEDLE_2026，请勿遗漏。' +
      '后续说明文字继续延伸。'.repeat(6)
    const excerpt = buildExcerpt(content, 'XYZZY_BODY_NEEDLE_2026', 60)

    expect(excerpt).toContain('XYZZY_BODY_NEEDLE_2026')
    expect(excerpt.startsWith('…')).toBe(true)
    expect(excerpt.endsWith('…')).toBe(true)
  })
})
