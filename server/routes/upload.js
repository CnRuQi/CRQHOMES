const express = require('express')
const router = express.Router()
const { authenticate } = require('../middleware/auth')
const { createRateLimit } = require('../middleware/rateLimit')
const { upload, uploadImage, handleMulterError } = require('../controllers/uploadController')

const uploadLimiter = createRateLimit('upload:image', {
  windowMs: 15 * 60 * 1000,
  limit: 60,
  message: {
    code: 429,
    message: '图片上传过于频繁，请稍后再试',
  },
  standardHeaders: true,
  legacyHeaders: false,
})

// POST /api/upload/image - 上传图片
router.post('/image', authenticate, uploadLimiter, upload.single('image'), uploadImage)

// 错误处理
router.use(handleMulterError)

module.exports = router
