const multer = require('multer')
const path = require('path')
const fs = require('fs')
const crypto = require('crypto')
const config = require('../config')
const { AppError } = require('../middleware/error')
const { success } = require('../utils/helpers')

// 文件签名验证
const MAGIC_BYTES = {
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47],
  'image/gif': [0x47, 0x49, 0x46],
  'image/webp': [0x52, 0x49, 0x46, 0x46],
}

// MIME 类型对应的安全扩展名（不信任客户端提供的 originalname）
const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
}

function verifyFileType(filePath, claimedMimetype) {
  const expected = MAGIC_BYTES[claimedMimetype]
  if (!expected) return false

  let fd
  try {
    fd = fs.openSync(filePath, 'r')
    const stat = fs.fstatSync(fd)
    if (stat.size < 12) return false

    // 读取头部 12 字节与尾部 12 字节：避免同步将高达 5MB 的文件整块读入内存阻塞事件循环，
    // 同时保留头部魔数 + 尾部结构（EOI / IEND / Trailer / RIFF 长度）完整性校验
    const head = Buffer.alloc(12)
    fs.readSync(fd, head, 0, 12, 0)

    if (!expected.every((byte, i) => head[i] === byte)) {
      return false
    }

    const tailSize = Math.min(12, stat.size)
    const tail = Buffer.alloc(tailSize)
    fs.readSync(fd, tail, 0, tailSize, stat.size - tailSize)

    switch (claimedMimetype) {
      case 'image/jpeg':
        // JPEG 必须以 EOI 标记 FFD9 结尾（拦截尾部追加 HTML/PHP 的 polyglot）
        return tailSize >= 2 && tail[tailSize - 2] === 0xff && tail[tailSize - 1] === 0xd9
      case 'image/png':
        // PNG 必须以 IEND 块结尾: 00 00 00 00 49 45 4E 44 AE 42 60 82
        return (
          tailSize >= 12 && tail[0] === 0x00 && tail.subarray(4, 8).toString('latin1') === 'IEND'
        )
      case 'image/gif':
        // GIF 必须以 0x3B（trailer）结尾
        return tail[tailSize - 1] === 0x3b
      case 'image/webp': {
        // webp: RIFF + 文件长度字段 + WEBP 容器头，长度与文件大小必须一致
        const riffSize = head.readUInt32LE(4)
        const webpMagic = [0x57, 0x45, 0x42, 0x50] // "WEBP"
        const hasWebpHeader = webpMagic.every((byte, i) => head[8 + i] === byte)
        return hasWebpHeader && riffSize === stat.size - 8
      }
      default:
        return false
    }
  } finally {
    if (fd !== undefined) {
      fs.closeSync(fd)
    }
  }
}

// 确保上传目录存在
const uploadDir = path.resolve(config.upload.dir)
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true })
}

// 配置 multer
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const date = new Date()
    const yearMonth = `${date.getFullYear()}${(date.getMonth() + 1).toString().padStart(2, '0')}`
    const dir = path.join(uploadDir, yearMonth)

    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true })
    }

    cb(null, dir)
  },
  filename: (req, file, cb) => {
    // 扩展名由服务端根据 MIME 决定，杜绝客户端通过 originalname 注入危险扩展名
    const ext = EXT_BY_MIME[file.mimetype] || '.bin'
    const uniqueName = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`
    cb(null, uniqueName)
  },
})

// 文件过滤
const fileFilter = (req, file, cb) => {
  if (config.upload.allowedTypes.includes(file.mimetype)) {
    cb(null, true)
  } else {
    cb(new AppError('不支持的文件类型', 400), false)
  }
}

const uploadLimits = {
  fileSize: config.upload.maxSize,
  files: 1,
  fields: 4,
  parts: 5,
  fieldNameSize: 100,
  fieldSize: 8 * 1024,
  headerPairs: 100,
}

const upload = multer({
  storage,
  fileFilter,
  limits: uploadLimits,
})

// 上传图片处理
function uploadImage(req, res, next) {
  try {
    if (!req.file) {
      throw new AppError('请选择要上传的文件', 400)
    }

    // 验证文件实际类型
    if (!verifyFileType(req.file.path, req.file.mimetype)) {
      fs.unlinkSync(req.file.path)
      throw new AppError('文件内容与声明的类型不匹配', 400)
    }

    // 生成访问 URL：磁盘目录可以在 server 外部，但公开路径始终从 /uploads 开始
    const relativePath = path.relative(uploadDir, req.file.path)
    if (!relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
      throw new AppError('上传文件路径无效', 500)
    }
    const url = `/uploads/${relativePath.replace(/\\/g, '/')}`

    success(
      res,
      {
        url,
        filename: req.file.filename,
        originalname: req.file.originalname,
        size: req.file.size,
        mimetype: req.file.mimetype,
      },
      '上传成功'
    )
  } catch (error) {
    next(error)
  }
}

// Multer 错误处理：所有 MulterError 统一映射为 400，避免落到 500
function handleMulterError(error, req, res, next) {
  if (error instanceof multer.MulterError) {
    const messages = {
      LIMIT_FILE_SIZE: `文件大小不能超过 ${config.upload.maxSize / 1024 / 1024}MB`,
      LIMIT_FILE_COUNT: '上传文件数量过多',
      LIMIT_UNEXPECTED_FILE: '上传了不允许的文件字段',
      LIMIT_PART_COUNT: '上传表单字段过多',
      LIMIT_FIELD_KEY: '上传字段名过长',
      LIMIT_FIELD_VALUE: '上传字段值过长',
      LIMIT_FIELD_COUNT: '上传字段数量过多',
    }
    return next(new AppError(messages[error.code] || `上传失败: ${error.code}`, 400))
  }
  next(error)
}

module.exports = { upload, uploadImage, handleMulterError, uploadLimits }
