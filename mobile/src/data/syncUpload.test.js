import { afterEach, describe, expect, it, vi } from 'vitest'

const post = vi.fn()
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true }, CapacitorHttp: { post } }))
vi.mock('@capacitor/filesystem', () => ({ Directory: {}, Filesystem: {} }))

const { uploadMarkEdits } = await import('./sync.js')
const { UPLOAD_BATCH } = await import('./markUpload.js')

afterEach(() => post.mockReset())

const edit = (uid) => ({
  uid, op: 'update', bookKey: 'b', chapterKey: '0', bookTitle: '原子习惯', bookAuthor: 'J', chapterTitle: 'c',
  anchor: { quote: 'q' }, note: 'n', baseNote: 'o', editedAt: 't', state: 'pending',
})
const ok = (edits) => ({ status: 200, data: { results: edits.map((e) => ({ uid: e.uid, status: 'applied' })) } })

// two-way-marks-sync.md §10 ②.
describe('uploadMarkEdits', () => {
  it('posts the edits with the pairing code and hands each batch\'s results over', async () => {
    const edits = Array.from({ length: UPLOAD_BATCH + 1 }, (_, i) => edit(`u${i}`))
    post.mockImplementation(async ({ data }) => ok(data.edits))
    const batches = []

    expect(await uploadMarkEdits('192.168.1.5', ' ABCDE-FGHJK ', edits, (r) => batches.push(r.length)))
      .toEqual({ supported: true })

    expect(batches).toEqual([UPLOAD_BATCH, 1])
    const [{ url, headers, data }] = post.mock.calls[0]
    expect(url).toBe('http://192.168.1.5:8090/api/mobile-sync/marks')
    expect(headers).toEqual({ 'X-Sync-Token': 'ABCDE-FGHJK', 'Content-Type': 'application/json' })
    expect(data.edits[0]).toEqual({
      uid: 'u0', op: 'update', book: { title: '原子习惯', author: 'J' }, chapter: { key: '0', title: 'c', partTitle: null },
      anchor: { quote: 'q' }, explanationHash: null, note: 'n', baseNote: 'o', editedAt: 't',
    })
  })

  it('reports a computer too old to take edits (404) instead of failing', async () => {
    post.mockResolvedValue({ status: 404, data: '' })
    const onBatch = vi.fn()
    expect(await uploadMarkEdits('h', 'c', [edit('u1')], onBatch)).toEqual({ supported: false })
    expect(onBatch).not.toHaveBeenCalled()
  })

  it('stops with a readable error on a wrong code, a lockout or no network', async () => {
    post.mockResolvedValueOnce({ status: 401 })
    await expect(uploadMarkEdits('h', 'c', [edit('u1')], vi.fn())).rejects.toThrow('配对码不对')
    post.mockResolvedValueOnce({ status: 429 })
    await expect(uploadMarkEdits('h', 'c', [edit('u1')], vi.fn())).rejects.toThrow('5 分钟')
    post.mockRejectedValueOnce(new Error('timeout'))
    await expect(uploadMarkEdits('h', 'c', [edit('u1')], vi.fn())).rejects.toThrow('连不上电脑')
  })

  it('keeps the results of the batches sent before a failure', async () => {
    const edits = Array.from({ length: UPLOAD_BATCH + 1 }, (_, i) => edit(`u${i}`))
    post.mockImplementationOnce(async ({ data }) => ok(data.edits)).mockRejectedValueOnce(new Error('wifi'))
    const got = []
    await expect(uploadMarkEdits('h', 'c', edits, (r) => got.push(...r))).rejects.toThrow('连不上电脑')
    expect(got).toHaveLength(UPLOAD_BATCH)
  })
})
