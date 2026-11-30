import { describe, it, expect, vi } from 'vitest'
import { ref } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createHead, renderDOMHead } from '@unhead/vue/client'
import NProgress from 'nprogress'
import '@/router'
import App from '@/App.vue'
import { useSeo } from '@/composables/useSeo'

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

describe('路由加载进度条可访问性', () => {
  it('hides the decorative progress bar from assistive technology', () => {
    expect(NProgress.settings.barSelector).toBe('.bar')
    expect(NProgress.settings.template).toContain('aria-hidden="true"')
    expect(NProgress.settings.template).not.toContain('role="bar"')
  })
})

describe('路由标题与 useSeo 协同', () => {
  it('离开使用 useSeo 的文章详情页进入归档页后，标题正确更新且不回退为旧标题', async () => {
    const PostStub = {
      setup() {
        useSeo({ title: ref('Love Letter') })
        return {}
      },
      template: '<article>post</article>',
    }
    const ArchivesStub = {
      template: '<section>archives</section>',
    }

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/post/:slug', name: 'Post', component: PostStub, meta: { title: '文章详情' } },
        { path: '/archives', name: 'Archives', component: ArchivesStub, meta: { title: '归档' } },
      ],
    })
    await router.push('/post/post-5')
    await router.isReady()

    const head = createHead()
    const wrapper = mount(App, {
      global: {
        plugins: [router, head],
        stubs: { Toast: true, Transition: false },
      },
    })
    await flushPromises()
    await renderDOMHead(head)
    expect(document.title).toBe('Love Letter - 披花沐雪')

    await router.push('/archives')
    await flushPromises()
    await renderDOMHead(head)
    expect(document.title).toBe('归档 - 披花沐雪')

    wrapper.unmount()
  })
})
