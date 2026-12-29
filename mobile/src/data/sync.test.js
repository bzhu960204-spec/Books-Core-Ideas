import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CapacitorHttp } from '@capacitor/core'
import {
  candidateAddresses, errorForStatus, exportUrl, findComputer, normalizeAddress, parsePairingLink,
} from './sync.js'

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false }, CapacitorHttp: { get: vi.fn() } }))

describe('parsePairingLink', () => {
  it('reads the hosts, port and code of the computer\'s QR code', () => {
    expect(parsePairingLink('bci-sync://pair?v=1&hosts=192.168.1.5%2C10.0.0.2%2C127.0.0.1&port=8091&code=ABCDE-FGHJK'))
      .toEqual({ hosts: ['192.168.1.5', '10.0.0.2', '127.0.0.1'], port: 8091, code: 'ABCDE-FGHJK' })
  })

  it('ignores anything else', () => {
    for (const text of ['', 'hello', 'https://example.com/pair?hosts=a&port=1&code=x', 'aom-sync://pair?hosts=a&port=1&code=x',
      'bci-sync://pair?port=8090&code=X', 'bci-sync://pair?hosts=a&port=abc&code=X', 'bci-sync://pair?hosts=a&port=8090']) {
      expect(parsePairingLink(text), text).toBeNull()
    }
  })
})

describe('candidateAddresses', () => {
  it('tries the entered address, then the QR code\'s, then the USB cable', () => {
    expect(candidateAddresses({ address: '10.0.0.2:8091', hosts: ['192.168.1.5', '10.0.0.2', '127.0.0.1'], port: 8091 }))
      .toEqual(['http://10.0.0.2:8091', 'http://192.168.1.5:8091', 'http://127.0.0.1:8091'])
  })

  it('also tries the USB cable for an address entered by hand, on its port', () => {
    expect(candidateAddresses({ address: '192.168.1.5:9000' })).toEqual(['http://192.168.1.5:9000', 'http://127.0.0.1:9000'])
  })
})

describe('findComputer', () => {
  const answers = new Map()
  beforeEach(() => {
    answers.clear()
    CapacitorHttp.get.mockReset()
    CapacitorHttp.get.mockImplementation(async ({ url }) => {
      const answer = answers.get(new URL(url).host)
      if (!answer) throw new Error('connect timed out')
      return answer
    })
  })
  const ok = { status: 200, data: { app: 'books-core-ideas', books: 3 } }

  it('keeps the first address that answers, e.g. the USB cable when the Wi-Fi is blocked', async () => {
    answers.set('127.0.0.1:8090', ok)

    const found = await findComputer({ address: '', hosts: ['192.168.1.5'], port: 8090 }, 'ABCDE-FGHJK')

    expect(found).toEqual({ address: '127.0.0.1:8090', info: ok.data })
    expect(CapacitorHttp.get).toHaveBeenCalledWith(expect.objectContaining({
      url: 'http://192.168.1.5:8090/api/mobile-sync/ping', headers: { 'X-Sync-Token': 'ABCDE-FGHJK' },
    }))
  })

  it('reports a wrong code rather than the addresses that could not be reached', async () => {
    answers.set('192.168.1.5:8090', { status: 401, data: '' })

    await expect(findComputer({ hosts: ['192.168.1.5'], port: 8090 }, 'WRONG')).rejects.toThrow('配对码不对')
  })

  it('reports an unreachable computer with the USB hint', async () => {
    await expect(findComputer({ hosts: ['192.168.1.5'], port: 8090 }, 'X')).rejects.toThrow('USB')
  })
})

describe('exportUrl', () => {
  it('asks for the chosen books, or every book without IDs', () => {
    expect(exportUrl('http://h:8090', [3, 12])).toBe('http://h:8090/api/mobile-sync/export?ids=3,12')
    expect(exportUrl('http://h:8090', null)).toBe('http://h:8090/api/mobile-sync/export')
  })
})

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
