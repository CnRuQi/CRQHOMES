import api from './index'

// 获取文章列表（前台）
export function getPosts(params = {}, config = {}) {
  return api.get('/posts', { ...config, params })
}

// 获取文章详情
export function getPost(id, config = {}) {
  return api.get(`/posts/${encodeURIComponent(id)}`, config)
}

// 获取所有文章（后台）
export function getAllPosts(params = {}, config = {}) {
  return api.get('/posts/admin', { ...config, params })
}

// 获取单篇文章（后台，含草稿）
export function getPostForAdmin(id, config = {}) {
  return api.get(`/posts/admin/${encodeURIComponent(id)}`, config)
}

// 创建文章
export function createPost(data) {
  return api.post('/posts', data)
}

// 更新文章
export function updatePost(id, data) {
  return api.put(`/posts/${id}`, data)
}

// 删除文章
export function deletePost(id) {
  return api.delete(`/posts/${id}`)
}

// 切换置顶
export function toggleTop(id) {
  return api.put(`/posts/${id}/top`)
}

// 获取归档
export function getArchives(params = {}, config = {}) {
  return api.get('/posts/archives', { ...config, params })
}

// 更新排序
export function updateSortOrder(posts) {
  return api.put('/posts/sort', { posts })
}

// 获取文章统计
export function getStats(config = {}) {
  return api.get('/posts/stats', config)
}

// 搜索文章
export function searchPosts(params = {}, config = {}) {
  return api.get('/posts/search', { ...config, params })
}
