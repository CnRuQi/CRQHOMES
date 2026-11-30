const express = require('express')
const router = express.Router()
const { createRateLimit } = require('../middleware/rateLimit')
const { getCachedSitemapData } = require('../controllers/sitemapController')

const sitemapLimiter = createRateLimit('sitemap', {
  windowMs: 15 * 60 * 1000,
  limit: 120,
  message: 'Too Many Requests',
  standardHeaders: true,
  legacyHeaders: false,
})

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

// GET /sitemap.xml
router.get('/', sitemapLimiter, (req, res) => {
  try {
    const { siteUrl, posts, categories } = getCachedSitemapData(req)

    let xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${escapeXml(siteUrl)}/</loc>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${escapeXml(siteUrl)}/archives</loc>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>`

    categories.forEach((cat) => {
      xml += `
  <url>
    <loc>${escapeXml(siteUrl)}/category/${escapeXml(cat.slug)}</loc>
    <changefreq>weekly</changefreq>
    <priority>0.7</priority>
  </url>`
    })

    posts.forEach((post) => {
      // lastmod 已由控制器规范化为 UTC ISO 8601（W3C sitemap 要求）
      const lastmod = post.lastmod || post.updated_at || post.published_at
      xml += `
  <url>
    <loc>${escapeXml(siteUrl)}/post/${escapeXml(post.slug)}</loc>
    <lastmod>${escapeXml(lastmod)}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.6</priority>
  </url>`
    })

    xml += '\n</urlset>'

    res.type('application/xml')
    res.send(xml)
  } catch (error) {
    console.error('生成 sitemap 失败:', error)
    res.status(500).send('Internal Server Error')
  }
})

module.exports = router
