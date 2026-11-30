import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRequire } from 'module'
import Database from 'better-sqlite3'
import { readFileSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)

const schemaSql = readFileSync(join(__dirname, '..', 'db', 'schema.sql'), 'utf-8')
const dbModulePath = require.resolve('../db')
const configModulePath = require.resolve('../config')
const errorModulePath = require.resolve('../middleware/error')
const postControllerPath = require.resolve('../controllers/postController')
const categoryControllerPath = require.resolve('../controllers/categoryController')
const uploadControllerPath = require.resolve('../controllers/uploadController')

const originalDb = require.cache[dbModulePath]
const originalConfig = require.cache[configModulePath]
const originalError = require.cache[errorModulePath]
const originalPostController = require.cache[postControllerPath]
const originalCategoryController = require.cache[categoryControllerPath]
const originalUploadController = require.cache[uploadControllerPath]

let db
const tempDirs = []

function setupFreshDb() {
  db = new Database(':memory:')
  db.exec(schemaSql)
  require.cache[dbModulePath] = {
    id: dbModulePath,
    filename: dbModulePath,
    loaded: true,
    exports: { getDb: () => db },
  }
  delete require.cache[postControllerPath]
  delete require.cache[categoryControllerPath]
  return {
    postController: require('../controllers/postController'),
    categoryController: require('../controllers/categoryController'),
  }
}

function captureRes() {
  const res = {
    statusCode: 200,
    headersSent: false,
    payload: null,
    status(code) {
      this.statusCode = code
      return this
    },
    json(data) {
      this.payload = data
      return this
    },
  }
  return res
}

afterEach(() => {
  if (db) {
    db.close()
    db = null
  }
  if (originalDb) require.cache[dbModulePath] = originalDb
  else delete require.cache[dbModulePath]

  if (originalConfig) require.cache[configModulePath] = originalConfig
  else delete require.cache[configModulePath]

  if (originalError) require.cache[errorModulePath] = originalError
  else delete require.cache[errorModulePath]

  if (originalPostController) require.cache[postControllerPath] = originalPostController
  else delete require.cache[postControllerPath]

  if (originalCategoryController) require.cache[categoryControllerPath] = originalCategoryController
  else delete require.cache[categoryControllerPath]

  if (originalUploadController) require.cache[uploadControllerPath] = originalUploadController
  else delete require.cache[uploadControllerPath]

  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('生产环境 5xx 服务端错误日志', () => {
  it('production 环境下 500 错误在对外隐藏详情的同时记录服务端日志', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    require.cache[configModulePath] = {
      id: configModulePath,
      filename: configModulePath,
      loaded: true,
      exports: { env: 'production' },
    }
    delete require.cache[errorModulePath]
    const { errorHandler } = require('../middleware/error')

    const res = captureRes()
    errorHandler(
      new Error('SQLITE_BUSY: database is locked'),
      { method: 'POST', originalUrl: '/api/posts' },
      res,
      () => {}
    )

    expect(res.statusCode).toBe(500)
    expect(res.payload.message).toBe('服务器内部错误')
    expect(res.payload.stack).toBeUndefined()
    expect(errorSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      url: '/api/posts',
      statusCode: 500,
      message: 'SQLITE_BUSY: database is locked',
    })
    errorSpy.mockRestore()
  })
})

describe('文章标签精确匹配、已发布 slug 锁定与归档时区归一化', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('标签筛选使用逗号边界精确匹配，不把 Java 误匹配到 JavaScript', () => {
    const { postController } = setupFreshDb()
    db.prepare(
      `INSERT INTO posts (title, slug, content, tags, status) VALUES
       ('JS 指南', 'js-guide', '正文', 'JavaScript,Vue', 1),
       ('Java 指南', 'java-guide', '正文', 'Java,Spring', 1)`
    ).run()

    const res = captureRes()
    let err = null
    postController.getPosts({ query: { tag: 'Java' } }, res, (e) => {
      err = e
    })

    expect(err).toBeNull()
    expect(res.payload.data.list.map((p) => p.slug)).toEqual(['java-guide'])
  })

  it('已发布文章改标题保留原 slug 防断链，草稿改标题允许更新 slug', () => {
    const { postController } = setupFreshDb()
    const catId = db
      .prepare('INSERT INTO categories (name, slug) VALUES (?, ?)')
      .run('技术', 'tech').lastInsertRowid

    const publishedId = db
      .prepare(
        `INSERT INTO posts (title, slug, content, category_id, status)
         VALUES ('旧标题', 'old-slug', '正文', ?, 1)`
      )
      .run(catId).lastInsertRowid

    const draftId = db
      .prepare(
        `INSERT INTO posts (title, slug, content, category_id, status)
         VALUES ('草稿旧标题', 'draft-old', '', ?, 0)`
      )
      .run(catId).lastInsertRowid

    let err = null
    postController.updatePost(
      {
        params: { id: publishedId },
        body: { title: '新标题修正错字', content: '正文', category_id: catId, status: 1 },
      },
      captureRes(),
      (e) => {
        err = e
      }
    )
    expect(err).toBeNull()
    expect(db.prepare('SELECT slug FROM posts WHERE id = ?').get(publishedId).slug).toBe('old-slug')

    postController.updatePost(
      {
        params: { id: draftId },
        body: { title: 'draft-renamed', content: '', category_id: catId, status: 0 },
      },
      captureRes(),
      (e) => {
        err = e
      }
    )
    expect(err).toBeNull()
    expect(db.prepare('SELECT slug FROM posts WHERE id = ?').get(draftId).slug).toBe(
      'draft-renamed'
    )
  })

  it('归档按 Asia/Shanghai 分桶并对返回条目做 ISO 归一化', () => {
    const { postController } = setupFreshDb()
    // UTC 9月30日 18:00 = 北京时间 10月1日 02:00，应归入 2026-10 而非 2026-09
    db.prepare(
      `INSERT INTO posts (title, slug, content, status, published_at)
       VALUES ('国庆凌晨文章', 'oct-post', '正文', 1, '2026-09-30 18:00:00')`
    ).run()

    const res = captureRes()
    let err = null
    postController.getArchives({ query: {} }, res, (e) => {
      err = e
    })

    expect(err).toBeNull()
    expect(res.payload.data.archives).toHaveLength(1)
    expect(res.payload.data.archives[0]).toMatchObject({ year: 2026, month: 10 })
    expect(res.payload.data.archives[0].posts[0].published_at).toBe('2026-09-30T18:00:00.000Z')
  })

  it('分类列表同时返回已发布数、草稿数与文章总数', () => {
    const { categoryController } = setupFreshDb()
    const catId = db
      .prepare('INSERT INTO categories (name, slug) VALUES (?, ?)')
      .run('随笔', 'notes').lastInsertRowid

    db.prepare(
      `INSERT INTO posts (title, slug, content, category_id, status) VALUES
       ('已发', 'pub-1', '正文', ?, 1),
       ('草稿一', 'draft-1', '', ?, 0),
       ('草稿二', 'draft-2', '', ?, 0)`
    ).run(catId, catId, catId)

    const res = captureRes()
    let err = null
    categoryController.getCategories({}, res, (e) => {
      err = e
    })

    expect(err).toBeNull()
    expect(res.payload.data.categories[0]).toMatchObject({
      slug: 'notes',
      post_count: 1,
      draft_count: 2,
      total_post_count: 3,
    })
  })
})

describe('SITE_TIMEZONE 配置校验与上传尾字节拦截', () => {
  it('非法 SITE_TIMEZONE 拒绝启动', () => {
    const { createConfig } = require('../config')
    expect(() =>
      createConfig({
        NODE_ENV: 'test',
        SITE_TIMEZONE: 'Mars/Olympus',
      })
    ).toThrow(/SITE_TIMEZONE/)
  })

  it('头尾字节校验仍拦截尾部拼接 payload 的 JPEG polyglot 文件', () => {
    const uploadDir = mkdtempSync(join(tmpdir(), 'blog-polyglot-'))
    tempDirs.push(uploadDir)
    const dir = join(uploadDir, '202611')
    mkdirSync(dir, { recursive: true })
    const filePath = join(dir, 'bad.jpg')
    // 合法 JPEG 头部 + 尾部附加 HTML payload（不以 FFD9 结尾）
    writeFileSync(
      filePath,
      Buffer.concat([
        Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0xff, 0xd9]),
        Buffer.from('<script>alert(1)</script>'),
      ])
    )

    require.cache[configModulePath] = {
      id: configModulePath,
      filename: configModulePath,
      loaded: true,
      exports: {
        env: 'test',
        upload: { dir: uploadDir, maxSize: 5 * 1024 * 1024, allowedTypes: ['image/jpeg'] },
      },
    }
    delete require.cache[uploadControllerPath]
    const { uploadImage } = require('../controllers/uploadController')

    let nextError = null
    uploadImage(
      {
        file: {
          path: filePath,
          filename: 'bad.jpg',
          originalname: 'bad.jpg',
          size: 35,
          mimetype: 'image/jpeg',
        },
      },
      captureRes(),
      (err) => {
        nextError = err
      }
    )

    expect(nextError).not.toBeNull()
    expect(nextError.statusCode).toBe(400)
  })
})
