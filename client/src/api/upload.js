import api from './index'

// 上传图片（大图在慢网环境下允许更长超时，支持透传 onUploadProgress / signal）
export function uploadImage(file, config = {}) {
  const formData = new FormData()
  formData.append('image', file)

  return api.post('/upload/image', formData, {
    timeout: 60000,
    ...config,
    headers: {
      'Content-Type': 'multipart/form-data',
      ...config.headers,
    },
  })
}
