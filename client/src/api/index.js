import axios from 'axios'
import { useAuthStore } from '@/stores/auth'
import router from '@/router'

// 401 处理去重锁：编辑页多个并行请求同时 401 时只弹一次确认、跳转一次
let handling401 = false

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true,
})

// 响应拦截器
api.interceptors.response.use(
  (response) => {
    return response.data
  },
  (error) => {
    // 主动取消的过期请求（AbortController）：透传 canceled 标记，不触发全局错误/跳转
    if (axios.isCancel(error) || error?.code === 'ERR_CANCELED') {
      return Promise.reject({
        code: -1,
        canceled: true,
        message: '请求已取消',
      })
    }

    const { response } = error

    if (response) {
      const { status, data } = response
      const requestUrl = error.config?.url || ''
      // 登录密码错误与路由守卫恢复会话的 /auth/profile 401 交给调用方处理，
      // 避免与守卫并发跳转或在登录页把 redirect 参数套娃覆写
      const skipAuthRedirect =
        Boolean(error.config?.skipAuthRedirect) ||
        requestUrl.startsWith('/auth/login') ||
        requestUrl.startsWith('/auth/profile')

      // 401 未授权 - 检查是否在编辑页面
      if (status === 401 && !skipAuthRedirect && !handling401) {
        handling401 = true
        const currentRoute = router.currentRoute.value
        // 用完整路径（含 query）作为 redirect，登录后回跳不丢失参数
        const currentPath = currentRoute.fullPath
        const isEditing = currentPath.includes('/admin/posts/') && currentPath.includes('/edit')
        const isCreating = currentPath === '/admin/posts/create'

        if (isEditing || isCreating) {
          // 在编辑页面：明确告知未保存内容会丢失（过期状态下也无法保存）
          const shouldLogout = window.confirm('登录已过期，请重新登录（未保存的编辑内容将丢失）')
          if (!shouldLogout) {
            setTimeout(() => {
              handling401 = false
            }, 1500)
            return Promise.reject({
              code: 401,
              message: '登录已过期，请重新登录',
            })
          }
        }

        const authStore = useAuthStore()
        authStore.clearAuth()
        // 按路由 name 判重（不能用 fullPath，否则带 ?redirect= 的登录页会被误判为非登录页）
        if (currentRoute.name !== 'AdminLogin') {
          router.push({ name: 'AdminLogin', query: { redirect: currentPath } })
        }
        // 短暂加锁，吸收同一时刻并发的多个 401
        setTimeout(() => {
          handling401 = false
        }, 1500)
      }

      // 返回错误信息。data 是后端 AppError 携带的结构化附加信息
      // （如「该分类下还有几篇文章」），前端应优先读字段而不是解析 message
      return Promise.reject({
        code: status,
        message: data?.message || '请求失败',
        data: data?.data,
      })
    }

    // 网络错误
    return Promise.reject({
      code: 0,
      message: '网络连接失败',
    })
  }
)

export default api
