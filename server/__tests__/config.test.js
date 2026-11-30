import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const { createConfig } = require('../config')

const validSecret = 'a'.repeat(64)

function makeEnv(overrides = {}) {
  return {
    NODE_ENV: 'development',
    JWT_SECRET: validSecret,
    SITE_URL: 'https://blog.example.com',
    TRUST_PROXY: '',
    ...overrides,
  }
}

describe('runtime configuration', () => {
  it('requires an explicit JWT secret outside the test environment', () => {
    expect(() => createConfig(makeEnv({ JWT_SECRET: undefined }))).toThrow(/JWT_SECRET/)
  })

  it('rejects the example JWT secret', () => {
    expect(() =>
      createConfig(makeEnv({ JWT_SECRET: 'your-super-secret-key-change-this-in-production' }))
    ).toThrow(/JWT_SECRET/)
  })

  it('rejects a production JWT secret shorter than 32 characters', () => {
    expect(() =>
      createConfig(makeEnv({ NODE_ENV: 'production', JWT_SECRET: 'a'.repeat(31) }))
    ).toThrow(/32/)
  })

  it('requires SITE_URL in production', () => {
    expect(() => createConfig(makeEnv({ NODE_ENV: 'production', SITE_URL: undefined }))).toThrow(
      /SITE_URL/
    )
  })

  it('rejects an invalid production SITE_URL', () => {
    expect(() =>
      createConfig(makeEnv({ NODE_ENV: 'production', SITE_URL: 'javascript:alert(1)' }))
    ).toThrow(/SITE_URL/)
  })

  it('parses TRUST_PROXY as the configured proxy list', () => {
    const config = createConfig(makeEnv({ TRUST_PROXY: '127.0.0.1, 10.0.0.1' }))

    expect(config.trustProxy).toEqual(['127.0.0.1', '10.0.0.1'])
  })

  it('keeps development Host fallback available when SITE_URL is omitted', () => {
    const config = createConfig(makeEnv({ SITE_URL: undefined }))

    expect(config.siteUrl).toBe('')
  })

  it('accepts an optional shared rate-limit store module setting', () => {
    const config = createConfig(makeEnv({ RATE_LIMIT_STORE_MODULE: 'blog-rate-limit-store' }))

    expect(config.rateLimit?.storeModule).toBe('blog-rate-limit-store')
    expect(createConfig(makeEnv()).rateLimit?.storeModule).toBe('')
  })

  it('默认为空，即 CSP 只放行同源与 data:', () => {
    expect(createConfig(makeEnv()).csp.imgOrigins).toEqual([])
  })

  it('按逗号解析 CSP 图片白名单并归一化为 origin', () => {
    const config = createConfig(
      makeEnv({ CSP_IMG_ORIGINS: ' https://img.example.com/a.png , https://cdn.example.com ' })
    )

    expect(config.csp.imgOrigins).toEqual(['https://img.example.com', 'https://cdn.example.com'])
  })

  it('拒绝非 http(s) 与含认证信息的 CSP 图片源', () => {
    expect(() => createConfig(makeEnv({ CSP_IMG_ORIGINS: 'ftp://img.example.com' }))).toThrow(
      /CSP_IMG_ORIGINS/
    )
    expect(() => createConfig(makeEnv({ CSP_IMG_ORIGINS: 'https://u:p@img.example.com' }))).toThrow(
      /CSP_IMG_ORIGINS/
    )
    expect(() => createConfig(makeEnv({ CSP_IMG_ORIGINS: 'not-a-url' }))).toThrow(/CSP_IMG_ORIGINS/)
  })
})
