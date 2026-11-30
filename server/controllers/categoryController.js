const { getDb } = require('../db')
const { AppError } = require('../middleware/error')
const { success } = require('../utils/helpers')
const { invalidateSitemapCache } = require('./sitemapController')

function assertOptionalString(value, field) {
  if (value !== undefined && typeof value !== 'string') {
    throw new AppError(`${field}必须是字符串`, 400)
  }
}

// 获取所有分类（前台与后台共用：post_count 保持已发布文章数，同时附带草稿与总数供后台展示）
function getCategories(req, res, next) {
  try {
    const db = getDb()

    const categories = db
      .prepare(
        `
      SELECT 
        c.id, c.name, c.slug, c.description, c.sort,
        SUM(CASE WHEN p.status = 1 THEN 1 ELSE 0 END) as post_count,
        SUM(CASE WHEN p.status = 0 THEN 1 ELSE 0 END) as draft_count,
        COUNT(p.id) as total_post_count
      FROM categories c
      LEFT JOIN posts p ON p.category_id = c.id
      GROUP BY c.id
      ORDER BY c.sort ASC, c.created_at ASC
    `
      )
      .all()

    success(res, { categories })
  } catch (error) {
    next(error)
  }
}

// 创建分类
function createCategory(req, res, next) {
  try {
    const { name, slug, description, sort } = req.body

    assertOptionalString(name, '分类名称')
    assertOptionalString(slug, '分类别名')
    assertOptionalString(description, '分类描述')

    if (!name || !name.trim() || !slug || !slug.trim()) {
      throw new AppError('分类名称和别名不能为空', 400)
    }

    const db = getDb()

    // 检查别名是否已存在
    const existing = db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug)
    if (existing) {
      throw new AppError('分类别名已存在', 400)
    }

    const result = db
      .prepare('INSERT INTO categories (name, slug, description, sort) VALUES (?, ?, ?, ?)')
      .run(name, slug, description ?? '', sort ?? 0)

    const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(result.lastInsertRowid)
    invalidateSitemapCache()

    success(res, { category }, '分类创建成功')
  } catch (error) {
    next(error)
  }
}

// 更新分类
function updateCategory(req, res, next) {
  try {
    const { id } = req.params
    const { name, slug, description, sort } = req.body

    assertOptionalString(name, '分类名称')
    assertOptionalString(slug, '分类别名')
    assertOptionalString(description, '分类描述')

    const db = getDb()

    const existing = db
      .prepare('SELECT id, slug, description, sort FROM categories WHERE id = ?')
      .get(id)
    if (!existing) {
      throw new AppError('分类不存在', 404)
    }

    if (!name || !name.trim()) {
      throw new AppError('分类名称不能为空', 400)
    }

    // slug 未提供时保留原值（与验证器的 optional 语义一致）
    const newSlug = slug || existing.slug

    // 检查别名是否被其他分类使用
    const slugExists = db
      .prepare('SELECT id FROM categories WHERE slug = ? AND id != ?')
      .get(newSlug, id)
    if (slugExists) {
      throw new AppError('分类别名已存在', 400)
    }

    // 半更新语义：未提供的字段保留原值，避免静默清空 description/sort
    const newDescription = description !== undefined ? description : existing.description
    const newSort = sort !== undefined ? sort : existing.sort

    db.prepare(
      'UPDATE categories SET name = ?, slug = ?, description = ?, sort = ? WHERE id = ?'
    ).run(name, newSlug, newDescription ?? '', newSort ?? 0, id)

    const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(id)
    invalidateSitemapCache()

    success(res, { category }, '分类更新成功')
  } catch (error) {
    next(error)
  }
}

// 删除分类
function deleteCategory(req, res, next) {
  try {
    const { id } = req.params
    const db = getDb()

    const existing = db.prepare('SELECT id FROM categories WHERE id = ?').get(id)
    if (!existing) {
      throw new AppError('分类不存在', 404)
    }

    const { count } = db
      .prepare('SELECT COUNT(*) as count FROM posts WHERE category_id = ?')
      .get(id)
    if (count > 0) {
      // 同时给出结构化的 postCount：前端应读 data 字段判断，
      // 不要去正则匹配 message 里的中文文案（文案一改就断）
      throw new AppError(`该分类下还有 ${count} 篇文章，请先移除或转移文章`, 400, {
        postCount: count,
      })
    }

    db.prepare('DELETE FROM categories WHERE id = ?').run(id)
    invalidateSitemapCache()

    success(res, null, '分类删除成功')
  } catch (error) {
    next(error)
  }
}

module.exports = {
  getCategories,
  createCategory,
  updateCategory,
  deleteCategory,
}
