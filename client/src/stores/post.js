import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getPosts, getPost } from '@/api/post'
import { getCategories } from '@/api/category'

export const usePostStore = defineStore('post', () => {
  const posts = ref([])
  const categories = ref([])
  const pagination = ref({
    total: 0,
    page: 1,
    pageSize: 10,
    totalPages: 0,
  })

  let categoriesRequest = null

  // 获取文章列表
  async function fetchPosts(params = {}, config = {}) {
    const res = await getPosts(params, config)
    posts.value = res.data.list
    pagination.value = res.data.pagination
    return res
  }

  // 获取文章详情
  async function fetchPost(slugOrId, config = {}) {
    const res = await getPost(slugOrId, config)
    return res
  }

  // 获取分类列表（在途请求去重，避免 Navbar 与分类页同时发出重复请求）
  async function fetchCategories({ force = false } = {}) {
    if (!force && categories.value.length) return categories.value
    if (categoriesRequest) return categoriesRequest

    categoriesRequest = getCategories()
      .then((res) => {
        categories.value = res.data.categories
        return res
      })
      .catch((error) => {
        console.error('获取分类失败:', error)
      })
      .finally(() => {
        categoriesRequest = null
      })

    return categoriesRequest
  }

  return {
    posts,
    categories,
    pagination,
    fetchPosts,
    fetchPost,
    fetchCategories,
  }
})
