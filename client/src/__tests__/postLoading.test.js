import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import Post from '@/views/Post.vue'

const fetchPost = vi.fn()

vi.mock('@/stores/post', () => ({
  usePostStore: () => ({ fetchPost }),
}))
vi.mock('@/composables/useSeo', () => ({
  useSeo: () => {},
}))
vi.mock('@/composables/useToast', () => ({
  useToast: () => ({ error: vi.fn(), warning: vi.fn(), success: vi.fn() }),
}))

async function mountPost() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/post/:slug', component: Post }],
  })
  await router.push('/post/demo-post')
  await router.isReady()
  return mount(Post, { global: { plugins: [router], stubs: { Icon: true } } })
}

describe('文章页加载态', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('请求未返回时渲染与正文同构的骨架，并对读屏说明正在加载', async () => {
    // 永不完结的请求：保持在 loading 状态
    fetchPost.mockReturnValue(new Promise(() => {}))
    const wrapper = await mountPost()
    await flushPromises()

    const skeleton = wrapper.find('.article-skeleton')
    expect(skeleton.exists()).toBe(true)
    expect(skeleton.attributes('role')).toBe('status')
    expect(skeleton.attributes('aria-busy')).toBe('true')
    expect(skeleton.find('.sr-only').text()).toBe('正在加载文章')
    // 骨架要有正文行，不能只是一枚 spinner
    expect(wrapper.findAll('.article-skeleton .skeleton-line').length).toBe(3)

    wrapper.unmount()
  })

  it('数据返回后骨架消失，换成文章主体', async () => {
    fetchPost.mockResolvedValue({
      data: {
        post: {
          id: 1,
          slug: 'demo-post',
          title: '演示文章',
          content: '正文内容',
          summary: '',
          tags: [],
          views: 0,
          published_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-02T00:00:00.000Z',
        },
        prev: null,
        next: null,
      },
    })
    const wrapper = await mountPost()
    await flushPromises()

    expect(wrapper.find('.article-skeleton').exists()).toBe(false)
    expect(wrapper.find('h1').text()).toBe('演示文章')

    wrapper.unmount()
  })
})
