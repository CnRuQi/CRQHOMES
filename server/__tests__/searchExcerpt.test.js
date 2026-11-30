import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createRequire } from 'module'
import Database from 'better-sqlite3'
import { readFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

// ESM 测试环境下 __dirname 可能未定义，显式推导
const __dirname = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)

let db
let searchPosts
let dbModulePath
let originalDbModule = null

beforeAll(() => {
  db = new Database(':memory:')
  const schema = readFileSync(join(__dirname, '..', 'db', 'schema.sql'), 'utf-8')
  db.exec(schema)

  // postController 是 CJS 且内部 require('../db') 时解构 getDb，
  // 与 postController.test.js 保持同一套内存库替换方式
  dbModulePath = require.resolve('../db')
  originalDbModule = require.cache[dbModulePath]
  require.cache[dbModulePath] = {
    id: dbModulePath,
    filename: dbModulePath,
    loaded: true,
    exports: { getDb: () => db },
  }

  searchPosts = require('../controllers/postController.js').searchPosts
})

afterAll(() => {
  if (originalDbModule) {
    require.cache[dbModulePath] = originalDbModule
  } else {
    delete require.cache[dbModulePath]
  }
  if (db) db.close()
})

let seq = 0
function insertPost({ title, summary = '', content }) {
  seq += 1
  const slug = `search-${seq}-${Math.random().toString(36).slice(2, 8)}`
  const result = db
    .prepare(
      `INSERT INTO posts (title, slug, content, summary, category_id, tags, is_top, status, sort_order, published_at)
       VALUES (?, ?, ?, ?, NULL, '', 0, 1, 0, ?)`
    )
    .run(title, slug, content, summary, '2026-01-0' + (seq % 9) + ' 10:00:00')
  return result.lastInsertRowid
}

function captureRes() {
  const res = {
    payload: null,
    json(data) {
      this.payload = data
      return this
    },
  }
  return res
}

function runSearch(keyword) {
  const res = captureRes()
  let error = null
  searchPosts({ query: { keyword } }, res, (err) => {
    error = err
  })
  return { res, error }
}

describe('searchPosts 命中片段', () => {
  it('只命中正文时补 excerpt，且片段里含关键词', () => {
    insertPost({
      title: '关于写作的一点想法',
      content: '# 开场\n\n这里有一段[原文链接](https://b23.tv/abc) 的文字，用来验证正文命中。',
    })

    const { res, error } = runSearch('链接')
    expect(error).toBeNull()
    expect(res.payload.code).toBe(200)

    const list = res.payload.data.list
    expect(list.length).toBe(1)
    expect(typeof list[0].excerpt).toBe('string')
    expect(list[0].excerpt).toContain('链接')
    // Markdown 语法必须被清掉，不能把 []() 漏给读者
    expect(list[0].excerpt).not.toContain('](')
    expect(list[0].excerpt).not.toContain('#')
  })

  it('标题命中时不附加 excerpt，保持列表接口的字段形状', () => {
    insertPost({ title: '命中标题的关键词', content: '正文里没有那个词' })

    const { res } = runSearch('关键词')
    const list = res.payload.data.list
    expect(list.length).toBe(1)
    expect(list[0].excerpt).toBeUndefined()
  })

  it('空关键词直接返回空列表，不查正文', () => {
    const { res } = runSearch('   ')
    expect(res.payload.data.list).toEqual([])
    expect(res.payload.data.pagination.total).toBe(0)
  })
})
