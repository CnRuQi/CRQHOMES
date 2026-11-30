import { createRouter, createWebHistory } from 'vue-router'
import NProgress from 'nprogress'
import 'nprogress/nprogress.css'
import { useAuthStore } from '@/stores/auth'
import { saveListScroll, getListScroll, clearListScroll } from '@/assets/js/utils'

NProgress.configure({
  showSpinner: false,
  barSelector: '.bar',
  template: '<div class="bar" aria-hidden="true"><div class="peg"></div></div>',
})

// 需要保存/恢复滚动位置的列表类路由
const SCROLLABLE_LIST_NAMES = ['Home', 'Category', 'Search', 'Archives']

const routes = [
  // 前台路由（带布局）
  {
    path: '/',
    component: () => import('@/views/DefaultLayout.vue'),
    children: [
      {
        path: '',
        name: 'Home',
        component: () => import('@/views/Home.vue'),
        meta: { title: '首页' },
      },
      {
        path: 'post/:slug',
        name: 'Post',
        component: () => import('@/views/Post.vue'),
        meta: { title: '文章详情' },
      },
      {
        path: 'category/:slug',
        name: 'Category',
        component: () => import('@/views/Home.vue'),
        meta: { title: '分类' },
      },
      {
        path: 'archives',
        name: 'Archives',
        component: () => import('@/views/Archives.vue'),
        meta: { title: '归档' },
      },
      {
        path: 'search',
        name: 'Search',
        component: () => import('@/views/Search.vue'),
        meta: { title: '搜索' },
      },
      {
        // 未匹配的路径也要留在站点外壳里：读者在 404 页仍需要导航与地标，
        // 而不是被丢进一个没有页头页脚的孤立页面。
        path: ':pathMatch(.*)*',
        name: 'NotFound',
        component: () => import('@/views/NotFound.vue'),
        meta: { title: '页面不存在' },
      },
    ],
  },

  // 后台路由
  {
    path: '/admin/login',
    name: 'AdminLogin',
    component: () => import('@/views/admin/Login.vue'),
    meta: { title: '登录', guest: true },
  },
  {
    path: '/admin',
    component: () => import('@/views/admin/Layout.vue'),
    meta: { requiresAuth: true },
    children: [
      {
        path: '',
        name: 'Dashboard',
        component: () => import('@/views/admin/Dashboard.vue'),
        meta: { title: '仪表盘' },
      },
      {
        path: 'posts',
        name: 'AdminPosts',
        component: () => import('@/views/admin/Posts.vue'),
        meta: { title: '文章管理' },
      },
      {
        path: 'posts/create',
        name: 'PostCreate',
        component: () => import('@/views/admin/Editor.vue'),
        meta: { title: '写文章' },
      },
      {
        path: 'posts/:id/edit',
        name: 'PostEdit',
        component: () => import('@/views/admin/Editor.vue'),
        meta: { title: '编辑文章' },
      },
      {
        path: 'categories',
        name: 'Categories',
        component: () => import('@/views/admin/Categories.vue'),
        meta: { title: '分类管理' },
      },
    ],
  },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    // 浏览器前进/后退：列表页暂存原生位置，供数据渲染完成后精确校正
    if (savedPosition) {
      if (SCROLLABLE_LIST_NAMES.includes(to.name)) {
        saveListScroll(to.fullPath, savedPosition.top)
      }
      // 瞬时定位，避免全局 scroll-behavior:smooth 把恢复变成缓慢动画
      return { ...savedPosition, behavior: 'auto' }
    }
    // 仅「从文章详情返回列表」时恢复记忆位置；其他方式进入列表则清残留并回顶部
    if (from.name === 'Post' && SCROLLABLE_LIST_NAMES.includes(to.name)) {
      const y = getListScroll(to.fullPath)
      if (y !== null) {
        return { top: y, behavior: 'auto' }
      }
    } else if (SCROLLABLE_LIST_NAMES.includes(to.name)) {
      clearListScroll(to.fullPath)
    }
    return { top: 0 }
  },
})

// 路由守卫
router.beforeEach(async (to, from, next) => {
  NProgress.start()

  // 从列表类页面进入文章详情时，记住列表的滚动位置（返回时恢复）
  if (SCROLLABLE_LIST_NAMES.includes(from.name) && to.name === 'Post') {
    saveListScroll(from.fullPath)
  }

  // 设置页面标题
  document.title = to.meta.title ? `${to.meta.title} - 披花沐雪` : '披花沐雪'

  const authStore = useAuthStore()

  // 需要认证的路由：user 未加载时通过 httpOnly cookie 恢复登录态
  if (to.meta.requiresAuth && !authStore.user) {
    try {
      await authStore.fetchUser()
    } catch (error) {
      // 只有确认未登录（401）才按「请重新登录」处理。网络错误或服务端 5xx
      // 时带上 offline 标记，让登录页说明是连不上服务器，避免看起来像被登出。
      // 注意读 error.code 而不是 error.response.status：api/index.js 的响应拦截器
      // 把错误归一成了 { code, message } 普通对象，没有 response 字段
      const unauthorized = error?.code === 401
      next({
        name: 'AdminLogin',
        query: { redirect: to.fullPath, ...(unauthorized ? {} : { reason: 'offline' }) },
      })
      return
    }
  }

  // 游客路由（已登录用户不能访问）
  if (to.meta.guest && authStore.isAuthenticated) {
    next({ name: 'Dashboard' })
    return
  }

  next()
})

router.afterEach(() => {
  NProgress.done()
})

export default router
