import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import Search from '@/views/Search.vue'
import Post from '@/views/Post.vue'
import Archives from '@/views/Archives.vue'
import Dashboard from '@/views/admin/Dashboard.vue'
import Editor from '@/views/admin/Editor.vue'
import { debounce } from '@/assets/js/utils'
import { useTheme } from '@/composables/useTheme'
import {
  searchPosts,
  getArchives,
  getStats,
  getAllPosts,
  getPostForAdmin,
  updatePost,
} from '@/api/post'
import { getCategories } from '@/api/category'

const fetchPostMock = vi.fn()

vi.mock('@/api/post', () => ({
  searchPosts: vi.fn(),
  getArchives: vi.fn(),
  getStats: vi.fn(),
  getAllPosts: vi.fn(),
  getPostForAdmin: vi.fn(),
  updatePost: vi.fn(),
  createPost: vi.fn(),
}))

vi.mock('@/api/category', () => ({
  getCategories: vi.fn(),
}))

vi.mock('@/api/upload', () => ({
  uploadImage: vi.fn(),
}))

vi.mock('@/stores/post', () => ({
  usePostStore: () => ({
    fetchPost: fetchPostMock,
  }),
}))

vi.mock('@/composables/useSeo', () => ({
  useSeo: () => {},
}))

vi.mock('@/composables/useToast', () => ({
  useToast: () => ({
    error: vi.fn(),
    warning: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
  }),
}))

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

if (!window.matchMedia) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }))
}

describe('debounce.cancel', () => {
  it('取消后不再执行延迟回调', async () => {
    vi.useFakeTimers()
    const fn = vi.fn()
    const debounced = debounce(fn, 200)
    debounced('a')
    debounced.cancel()
    await vi.advanceTimersByTimeAsync(300)
    expect(fn).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
})

describe('Search 卸载与导航隔离', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('在途搜索返回前离开搜索页时，中止请求且不污染目标页面 URL', async () => {
    const req = deferred()
    let capturedSignal = null
    searchPosts.mockImplementationOnce((_params, config) => {
      capturedSignal = config?.signal || null
      return req.promise
    })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/search', name: 'Search', component: Search },
        { path: '/archives', name: 'Archives', component: { template: '<div>归档</div>' } },
      ],
    })
    await router.push('/search?q=vue')
    await router.isReady()

    // 经真实 <router-view> 挂载，切到 /archives 时自动卸载 Search（同时保持 router 存活）
    const wrapper = mount(
      { template: '<router-view />' },
      { global: { plugins: [router], stubs: { Icon: true, PostCard: true } } }
    )
    await flushPromises()
    expect(capturedSignal?.aborted).toBe(false)

    await router.push('/archives')
    await flushPromises()
    expect(capturedSignal?.aborted).toBe(true)

    req.resolve({
      data: {
        list: [{ id: 1, title: 'Vue 文章', tags: [], created_at: '2026-01-01T00:00:00.000Z' }],
        pagination: { total: 1, page: 1, pageSize: 10, totalPages: 1 },
      },
    })
    await flushPromises()

    expect(router.currentRoute.value.fullPath).toBe('/archives')
    wrapper.unmount()
  })
})

describe('Post 错误态区分与重试', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  async function mountPostPage() {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/post/:slug', name: 'Post', component: Post },
        { path: '/', component: { template: '<div />' } },
      ],
    })
    await router.push('/post/demo')
    await router.isReady()
    return mount(Post, {
      global: { plugins: [router], stubs: { Icon: true, MarkdownContent: true } },
    })
  }

  it('网络/500 错误显示可重试错误态，点击重试后恢复正文', async () => {
    fetchPostMock
      .mockRejectedValueOnce({ code: 500, message: '服务器内部错误' })
      .mockResolvedValueOnce({
        data: {
          post: {
            id: 1,
            slug: 'demo',
            title: '恢复后的文章',
            content: '正文',
            tags: [],
            views: 1,
            published_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-01T00:00:00.000Z',
          },
          prev: null,
          next: null,
        },
      })

    const wrapper = await mountPostPage()
    await flushPromises()

    expect(wrapper.text()).toContain('文章加载失败')
    expect(wrapper.text()).not.toContain('文章不存在')

    await wrapper
      .findAll('button')
      .find((b) => b.text().includes('重新加载'))
      .trigger('click')
    await flushPromises()

    expect(wrapper.find('h1').text()).toBe('恢复后的文章')
    wrapper.unmount()
  })

  it('明确 404 时显示文章不存在', async () => {
    fetchPostMock.mockRejectedValueOnce({ code: 404, message: '文章不存在' })
    const wrapper = await mountPostPage()
    await flushPromises()

    expect(wrapper.text()).toContain('文章不存在')
    wrapper.unmount()
  })
})

describe('Archives 总数与页码同步', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('多页归档副标题展示全站总数，并响应 route.query.page 变化', async () => {
    getArchives
      .mockResolvedValueOnce({
        data: {
          archives: [
            {
              year: 2026,
              month: 10,
              posts: [
                {
                  id: 1,
                  slug: 'p1',
                  title: '第一页文章',
                  published_at: '2026-10-01T00:00:00.000Z',
                },
              ],
            },
          ],
          pagination: { total: 85, page: 1, pageSize: 50, totalPages: 2 },
        },
      })
      .mockResolvedValueOnce({
        data: {
          archives: [
            {
              year: 2025,
              month: 12,
              posts: [
                {
                  id: 2,
                  slug: 'p2',
                  title: '第二页文章',
                  published_at: '2025-12-01T00:00:00.000Z',
                },
              ],
            },
          ],
          pagination: { total: 85, page: 2, pageSize: 50, totalPages: 2 },
        },
      })

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/archives', component: Archives },
        { path: '/post/:slug', component: { template: '<div />' } },
      ],
    })
    await router.push('/archives')
    await router.isReady()

    const wrapper = mount(Archives, { global: { plugins: [router] } })
    await flushPromises()

    expect(wrapper.text()).toContain('共 85 篇文章')
    expect(wrapper.text()).toContain('第一页文章')

    await router.push('/archives?page=2')
    await flushPromises()

    expect(wrapper.text()).toContain('第二页文章')
    wrapper.unmount()
  })
})

describe('Dashboard 部分失败容错与重试', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('单接口失败不拖垮其余区块并展示重试入口', async () => {
    getStats.mockResolvedValueOnce({ data: { totalPosts: 12, totalViews: 345, topPosts: 2 } })
    getAllPosts.mockResolvedValueOnce({
      data: {
        list: [{ id: 1, title: '最新文章', status: 1, created_at: '2026-01-01T00:00:00.000Z' }],
      },
    })
    getCategories.mockRejectedValueOnce(new Error('categories down'))

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:pathMatch(.*)*', component: { template: '<div />' } }],
    })
    await router.push('/admin')
    await router.isReady()

    const wrapper = mount(Dashboard, {
      global: { plugins: [router], stubs: { Icon: true } },
    })
    await flushPromises()

    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('最新文章')
    expect(wrapper.text()).toContain('重试')
    wrapper.unmount()
  })
})

describe('Editor 保存草稿失败不污染本地状态', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getCategories.mockResolvedValue({ data: { categories: [{ id: 1, name: '默认分类' }] } })
    getPostForAdmin.mockResolvedValue({
      data: {
        post: {
          id: 1,
          title: '已发布文章',
          content: '正文',
          summary: '',
          cover_image: '',
          category_id: 1,
          tags: [],
          is_top: 0,
          status: 1,
          published_at: '2026-01-01T00:00:00.000Z',
        },
      },
    })
  })

  it('转草稿接口失败后再次点击仍会弹出下线二次确认', async () => {
    updatePost.mockRejectedValueOnce(new Error('network error'))
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/admin/posts/:id/edit', component: Editor },
        { path: '/admin/posts', component: { template: '<div />' } },
      ],
    })
    await router.push('/admin/posts/1/edit')
    await router.isReady()

    const wrapper = mount(Editor, {
      global: { plugins: [router], stubs: { MarkdownEditor: true, Icon: true } },
    })
    await flushPromises()

    const draftBtn = wrapper.findAll('button').find((b) => b.text().includes('保存草稿'))
    await draftBtn.trigger('click')
    await flushPromises()

    confirmSpy.mockReturnValue(false)
    await draftBtn.trigger('click')
    await flushPromises()

    expect(confirmSpy).toHaveBeenCalledTimes(2)
    expect(updatePost).toHaveBeenCalledTimes(1)
    confirmSpy.mockRestore()
    wrapper.unmount()
  })
})

describe('useTheme 容错', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('localStorage 受限时 initTheme 与 toggle 不抛错', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })

    const { initTheme, toggle } = useTheme()
    expect(() => initTheme()).not.toThrow()
    expect(() => toggle()).not.toThrow()
  })
})
