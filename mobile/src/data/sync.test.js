import { describe, expect, it } from 'vitest'
import { errorForStatus, normalizeAddress } from './sync.js'

describe('normalizeAddress', () => {
  it('adds the scheme and the default port, and keeps an explicit one', () => {
    expect(normalizeAddress(' 192.168.1.5 ')).toBe('http://192.168.1.5:8090')
    expect(normalizeAddress('192.168.1.5:9000')).toBe('http://192.168.1.5:9000')
    expect(normalizeAddress('http://192.168.1.5:8090/')).toBe('http://192.168.1.5:8090')
  })

  it('rejects empty or malformed input with a readable message', () => {
    expect(() => normalizeAddress('')).toThrow('请填写')
    expect(() => normalizeAddress('192.168.1.5:abc')).toThrow('地址格式不对')
  })
})

describe('errorForStatus', () => {
  it('explains the backend guard responses', () => {
    expect(errorForStatus(401)).toContain('配对码不对')
    expect(errorForStatus(429)).toContain('5 分钟')
    expect(errorForStatus(404)).toContain('-MobileSync')
  })
})
