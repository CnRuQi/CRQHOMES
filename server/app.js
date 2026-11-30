const express = require('express')
const cors = require('cors')
const helmet = require('helmet')
const config = require('./config')
const { initDb } = require('./db')
const { errorHandler, notFound } = require('./middleware/error')
const { csrfProtection } = require('./middleware/csrf')

// 路由
const authRoutes = require('./routes/auth')
const postRoutes = require('./routes/post')
const categoryRoutes = require('./routes/category')
const uploadRoutes = require('./routes/upload')
const sitemapRoutes = require('./routes/sitemap')

// 初始化数据库
initDb()

const app = express()

// 信任反向代理（配置值决定信任范围，用于正确识别客户端 IP 和限流）
app.set('trust proxy', config.trustProxy)

// 安全中间件
// img-src 默认只放行同源与 data:，外链封面需要显式配置 CSP_IMG_ORIGINS 才能加载。
// 其余指令沿用 helmet 默认值（传入 directives 时 helmet 会自动合并默认项）。
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        'img-src': ["'self'", 'data:', ...config.csp.imgOrigins],
      },
    },
  })
)

// API 响应禁止缓存（列表/搜索等动态数据不应在浏览器或代理中滞留）
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
})

// CORS
app.use(cors(config.cors))
app.use('/api', csrfProtection)

// 解析请求体：文章接口允许较大 Markdown 正文（5MB），其余接口收紧至 256KB 防大包滥用
app.use('/api/posts', express.json({ limit: '5mb' }))
app.use(express.json({ limit: '256kb' }))
app.use(express.urlencoded({ extended: true, limit: '256kb' }))

// 静态文件
app.use(
  '/uploads',
  express.static(config.upload.dir, {
    maxAge: '30d',
    immutable: true, // 文件名含随机串，可安全长期缓存
    etag: true,
    setHeaders(res) {
      res.setHeader('X-Content-Type-Options', 'nosniff')
    },
  })
)

// Sitemap
app.use('/sitemap.xml', sitemapRoutes)

// API 路由
app.use('/api/auth', authRoutes)
app.use('/api/posts', postRoutes)
app.use('/api/categories', categoryRoutes)
app.use('/api/upload', uploadRoutes)

// 健康检查
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

// 404 处理
app.use(notFound)

// 错误处理
app.use(errorHandler)

// 启动服务器（监听端口占用等错误，避免进程异常崩溃）
const server = app.listen(config.port, () => {
  console.info(`服务器运行在 http://localhost:${config.port}`)
  console.info(`环境: ${config.env}`)
  if (!config.rateLimit.storeModule) {
    console.warn(
      '限流使用进程内存 store，仅适用于单实例部署；多实例部署需配置 RATE_LIMIT_STORE_MODULE'
    )
  }
})

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${config.port} 已被占用，请更换 PORT 或停止占用进程后重试`)
  } else {
    console.error('服务器启动失败:', error.message)
  }
  process.exit(1)
})

// 每小时清理一次过期浏览记录
const { cleanupOldViews } = require('./controllers/postController')
const { getDb } = require('./db')
const viewCleanupTimer = setInterval(
  () => {
    try {
      cleanupOldViews(getDb())
    } catch (error) {
      console.error('清理浏览记录失败:', error)
    }
  },
  60 * 60 * 1000
)

// 优雅关闭（SIGINT=Ctrl+C，SIGTERM=systemd/Docker 停止）：
// 先停接新请求并断开 keep-alive，等在途请求处理完再关库退出
function gracefulShutdown(signal) {
  console.info(`收到 ${signal}，正在关闭服务器...`)
  clearInterval(viewCleanupTimer)
  server.closeIdleConnections?.()
  server.close(() => {
    const { closeDb } = require('./db')
    closeDb()
    process.exit(0)
  })
  // 兜底：在途请求长时间未结束时强制退出（closeDb 幂等，连接已关闭时是 no-op）
  setTimeout(() => {
    const { closeDb } = require('./db')
    closeDb()
    process.exit(0)
  }, 10 * 1000).unref()
}
process.on('SIGINT', gracefulShutdown)
process.on('SIGTERM', gracefulShutdown)

module.exports = app
