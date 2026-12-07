# 架构约束文档

> 披花沐雪 - 系统架构与依赖方向

---

## 一、整体架构

```
┌─────────────────────────────────────────────────┐
│                   浏览器                         │
│              Vue 3 SPA (Vite)                    │
└─────────────┬───────────────────────────────────┘
              │ HTTP (localhost:5173 → :3000)
              │ /api/* + /uploads/*
┌─────────────▼───────────────────────────────────┐
│              Express 5 Server                    │
│  ┌──────────┬──────────┬──────────┬───────────┐ │
│  │  routes  │  middle  │  ctrl    │  utils    │ │
│  │  auth    │  auth    │  auth    │  helpers  │ │
│  │  post    │  error   │  post    │           │ │
│  │  category│  validat │  category│           │ │
│  │  upload  │          │          │           │ │
│  │  sitemap │          │          │           │ │
│  └────┬─────┴──────────┴────┬─────┴───────────┘ │
│       │                     │                    │
│  ┌────▼─────────────────────▼─────────────────┐ │
│  │         better-sqlite3 (db/)               │ │
│  │         data/blog.db                       │ │
│  └────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────┘
```

---

## 二、依赖方向与当前边界

```
routes → controllers → db
  ↓          ↓
middleware  utils
```

| 规则 | 说明 |
|------|------|
| routes 只做路由映射 | 禁止在 route 中写业务逻辑或 SQL |
| controllers 处理业务 | 当前通过 `server/db/index.js` 获取连接并执行参数化 SQL，可调用 utils，不可调用 routes |
| middleware 前置处理 | auth、validation、error 处理 |
| db 层管理连接与 schema | `index.js` 负责连接、WAL、迁移和初始化；独立数据访问层仍是后续整理目标 |
| utils 纯函数工具 | 无副作用，不依赖其他层 |

当前代码已经执行 `routes` 不直连数据库的约束，但尚未把全部 SQL 从 controllers 提取到独立 data-access 模块。后续若完成该提取，再将依赖方向收紧为 `controllers → data-access → db`，不能把目标状态当作当前事实。

**禁止的依赖方向：**
- db → controllers（禁止）
- routes → db（禁止，必须经过 controller）
- middleware → controllers（禁止）

---

## 三、前后端分层

### 前端（client/）

```
views/ → components/
  ↓         ↓
stores/ ← api/
  ↓
router/
```

| 层 | 职责 | 示例 |
|----|------|------|
| views/ | 页面级组件，一个路由对应一个 | Home.vue、Post.vue |
| components/ | 可复用 UI 组件 | Navbar.vue、PostCard.vue |
| stores/ | Pinia 状态管理 | auth.js、post.js |
| api/ | Axios HTTP 请求封装 | post.js、auth.js |
| router/ | 路由配置和守卫 | index.js |

**约束：**
- views 不可被其他 views 引用
- components 不可直接调用 api，通过 props/emit 或 store
- api 层统一在 `api/index.js` 配置 Axios 实例

### 后端（server/）

| 层 | 职责 | 文件 |
|----|------|------|
| routes/ | URL → controller 映射 | auth.js、post.js |
| controllers/ | 业务逻辑处理 | authController.js |
| middleware/ | 请求预处理 | auth.js、error.js |
| db/ | 连接、schema 与迁移 | index.js、schema.sql、init.js |
| config/ | 环境变量管理 | index.js |
| utils/ | 通用工具函数 | helpers.js |

---

## 四、数据库约束

### 表关系

```
users (1) ──────── (N) posts    [作者，当前单用户]
categories (1) ── (N) posts    [分类，外键 category_id]
posts (1) ──────── (N) view_tracking  [浏览记录]
```

### SQL 规则

1. **所有 SQL 必须参数化**：使用 `?` 占位符，禁止字符串拼接；当前 SQL 主要位于 controllers，并通过 `getDb()` 执行
2. **外键约束**：`posts.category_id → categories.id ON DELETE SET NULL`
3. **状态与删除**：`posts.status` 字段区分发布与草稿（1=发布，0=草稿）；`DELETE /api/posts/:id` 执行事务物理删除，并同步清理 `view_tracking` 中的关联记录
4. **索引**：高频查询字段必须有索引（status、is_top、category_id、created_at）

---

## 五、安全架构

| 层 | 安全措施 | 实现位置 |
|----|---------|---------|
| 传输 | HTTPS（生产环境） | Nginx 配置 |
| 认证 | JWT（`httpOnly` + `SameSite=Lax` Cookie 为主，兼支持 `Authorization: Bearer`）+ `token_version` 校验 | middleware/auth.js、controllers/authController.js |
| CSRF | Cookie 写请求来源校验（`Origin`/`Referer` 白名单与 `Sec-Fetch-Site`） | middleware/csrf.js |
| 输入 | express-validator | middleware/validator.js |
| 输出 | Helmet 安全头（含可配 `CSP_IMG_ORIGINS`） | app.js |
| 存储 | bcrypt 密码加密 | controllers/authController.js |
| 上传 | MIME 白名单 + 首尾魔数校验 + 服务端扩展名 + 大小与配额限制 | controllers/uploadController.js、routes/upload.js |
| 速率 | express-rate-limit（支持 `RATE_LIMIT_STORE_MODULE` 共享存储） | middleware/rateLimit.js、routes/* |

---

## 六、前端状态流

```
用户操作 → view → store action → api 调用 → 后端 API
                                    ↓
                              store mutation → 响应式 UI 更新
```

- 认证状态：`stores/auth.js` 管理用户信息（token 由后端 httpOnly cookie 维护，前端不可读）
- 文章数据：`stores/post.js` 管理文章列表和当前文章
- 路由守卫：`router/index.js` 检查 `requiresAuth` meta
