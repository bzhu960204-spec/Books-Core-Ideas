// End-to-end check of two-way mark sync (doc/mobile-app/two-way-marks-sync.md §12.1) against a
// running backend: the phone's own data functions make the edits, upload them the way SyncPage
// does, download the book again and show it. Off unless BCI_E2E_SYNC is set:
//   backend:  --app.mobile-sync.port=18612 --app.mobile-sync.token=ABCDE-FGHJK  (main port 18611)
//   mobile/:  BCI_E2E_SYNC=http://127.0.0.1:18611,http://127.0.0.1:18612,ABCDE-FGHJK npx vitest run src/data/markSync.e2e.test.js
// Use a throwaway database: it adds a book and marks.
import { describe, expect, it } from 'vitest'
import { bookKey, chaptersOf, parseManifest } from './archive.js'
import { chapterMarks, explanationHash, markWhere, newUid, nextEdit } from './markEdits.js'
import { applyUploadResults, editPayload, pendingEdits } from './markUpload.js'
import { openZip } from './zipReader.js'

const config = globalThis.process?.env?.BCI_E2E_SYNC
const [MAIN, SYNC, CODE] = (config ?? '').split(',')
const TOKEN = { 'X-Sync-Token': CODE }

async function api(method, path, body) {
  const res = await fetch(`${MAIN}/api${path}`, {
    method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`)
  return res.status === 204 ? null : res.json()
}

/** The book.json the phone gets when it syncs the book. */
async function download(bookId) {
  const res = await fetch(`${SYNC}/api/mobile-sync/export?ids=${bookId}`, { headers: TOKEN })
  expect(res.status).toBe(200)
  const zip = await openZip(new Blob([await res.arrayBuffer()]))
  const manifest = parseManifest(await zip.readText('manifest.json'))
  return JSON.parse(await zip.readText(manifest.books[0].path))
}

/** The phone: its downloaded book, library record and stored edits (markEditStore). */
const phoneOf = (book) => ({
  book, edits: new Map(), record: { bookKey: bookKey(book.title, book.author), title: book.title, author: book.author },
})
const chapterAt = (phone, key) => chaptersOf(phone.book).find((c) => c.key === key)
const shown = (phone, key) =>
  chapterMarks(chapterAt(phone, key).chapter, [...phone.edits.values()].filter((e) => e.chapterKey === key))

/** What the reader / notes do on a tap (useMarkEditing, ReaderPage highlight). */
function act(phone, key, action) {
  const c = chapterAt(phone, key)
  const full = { ...action, where: markWhere(phone.record, key, c.chapter.title, c.part?.title), editedAt: new Date().toISOString() }
  const uid = full.uid ?? full.mark.uid
  const next = nextEdit(phone.edits.get(uid), full)
  if (next) phone.edits.set(uid, next)
  else phone.edits.delete(uid)
}

const post = (base, edits) => fetch(`${base}/api/mobile-sync/marks`, {
  method: 'POST', headers: { ...TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ edits }),
})

/** SyncPage step ②: send the pending edits and record the answers. */
async function upload(phone, base = SYNC) {
  const pending = pendingEdits([...phone.edits.values()])
  const res = await post(base, pending.map(editPayload))
  expect(res.status).toBe(200)
  const { results } = await res.json()
  for (const e of applyUploadResults(pending, results)) phone.edits.set(e.uid, e)
  return Object.fromEntries(results.map((r) => [r.uid, r.status]))
}

/** SyncPage steps ③ ④: download the book again, clear its acknowledged edits. */
async function redownload(phone, bookId) {
  phone.book = await download(bookId)
  for (const [uid, e] of phone.edits) if (e.state === 'acked') phone.edits.delete(uid)
}

const desktopMarks = (bookId) => api('GET', `/books/${bookId}/marks`)

describe.skipIf(!config)('two-way mark sync, end to end', () => {
  it('runs the §12.1 checklist', async () => {
    const title = `E2E 原子习惯 ${Date.now()}`
    const explanation = '<p>习惯是自我提升的复利。每天进步百分之一。</p><p>真正的变化来自系统，而不是目标。</p>'
    const book = await api('POST', '/books', { title, author: 'James Clear' })
    const ch1 = await api('POST', `/books/${book.id}/chapters`, { title: '第1章', orderIndex: 1 })
    const ch2 = await api('POST', `/books/${book.id}/chapters`, { title: '第2章', orderIndex: 2 })
    await api('PUT', `/chapters/${ch1.id}/explanation`, { content: explanation })
    await api('PUT', `/chapters/${ch2.id}/explanation`, { content: '<p>你会跌落到系统的水平。</p>' })
    const desk = (quote, note) => api('POST', `/chapters/${ch1.id}/marks`, { quote, note })
    await desk('习惯是自我提升的复利', 'desk1')
    const both = await desk('每天进步百分之一', 'desk2')
    const gone = await desk('真正的变化来自系统', 'desk3')
    const edited = await desk('而不是目标', 'desk4')

    const phone = phoneOf(await download(book.id))
    const mark = (quote) => shown(phone, '0').find((m) => m.quote === quote)
    const uid = {
      kept: mark('习惯是自我提升的复利').uid, both: mark('每天进步百分之一').uid,
      gone: mark('真正的变化来自系统').uid, edited: mark('而不是目标').uid,
    }
    for (const u of Object.values(uid)) expect(u).toMatch(/^[0-9a-f-]{36}$/)

    // After the phone downloaded, the computer adds a chapter in front and edits two notes.
    await api('POST', `/books/${book.id}/chapters`, { title: '前言', orderIndex: 0 })
    await api('PATCH', `/marks/${both.id}`, { note: 'desk2 电脑改过' })
    await api('PATCH', `/marks/${edited.id}`, { note: 'desk4 电脑改过' })

    // The phone: a highlight with a note (✓1), one in a later chapter (✓9, made against an old
    // explanation: ✓7), an edit of an unchanged note (✓2), an edit both sides made (✓3), a delete
    // of an unchanged mark (✓4) and of a changed one (✓5), and a highlight undone before syncing (✓6).
    const created = newUid()
    act(phone, '0', {
      type: 'create', uid: created, note: '手机上写的', explanationHash: await explanationHash(explanation),
      anchor: { quote: '真正的变化', prefix: '', suffix: '来自系统', startOffset: 22, endOffset: 27 },
    })
    const later = newUid()
    act(phone, '1', { type: 'create', uid: later, note: '', explanationHash: 'old', anchor: { quote: '系统的水平' } })
    act(phone, '0', { type: 'update', mark: mark('习惯是自我提升的复利'), note: '手机改：desk1' })
    act(phone, '0', { type: 'update', mark: mark('每天进步百分之一'), note: '手机改：desk2' })
    act(phone, '0', { type: 'delete', mark: mark('真正的变化来自系统') })
    act(phone, '0', { type: 'delete', mark: mark('而不是目标') })
    const undone = newUid()
    act(phone, '0', { type: 'create', uid: undone, anchor: { quote: '复利' }, note: '' })
    act(phone, '0', { type: 'delete', mark: { uid: undone } })
    expect(phone.edits.has(undone)).toBe(false)

    // ✓8 No network: nothing reaches the computer and the edits stay pending.
    await expect(upload(phone, 'http://127.0.0.1:9')).rejects.toThrow()
    expect(pendingEdits([...phone.edits.values()])).toHaveLength(6)

    expect(await upload(phone)).toEqual({
      [created]: 'applied', [later]: 'applied', [uid.kept]: 'applied', [uid.both]: 'merged',
      [uid.gone]: 'applied', [uid.edited]: 'kept',
    })
    const after = await desktopMarks(book.id)
    // ✓8 The same batch sent again changes nothing.
    expect((await post(SYNC, [...phone.edits.values()].map(editPayload))).status).toBe(200)
    expect(await desktopMarks(book.id)).toEqual(after)

    const onDesktop = new Map(after.map((m) => [m.quote, m]))
    expect(onDesktop.get('真正的变化')).toMatchObject({ note: '手机上写的', source: 'phone', chapterId: ch1.id, anchorStale: false })
    expect(onDesktop.get('系统的水平')).toMatchObject({ source: 'phone', chapterId: ch2.id, anchorStale: true })
    expect(onDesktop.get('习惯是自我提升的复利').note).toBe('手机改：desk1')
    expect(onDesktop.get('每天进步百分之一').note)
      .toMatch(/^desk2 电脑改过\n\n---\n\n\*—— 手机上的修改（\d{4}-\d\d-\d\d \d\d:\d\d）——\*\n\n手机改：desk2$/)
    expect(onDesktop.get('而不是目标').note).toBe('desk4 电脑改过')
    expect(onDesktop.has('真正的变化来自系统')).toBe(false)
    expect((await api('GET', '/marks/trash')).find((t) => t.id === gone.id)).toMatchObject({ deletedBy: 'phone' })

    // Downloaded again, the phone shows the computer's result and has nothing left to upload
    // (前言 is now chapter 0, 第1章 chapter 1).
    await redownload(phone, book.id)
    expect(phone.edits.size).toBe(0)
    const ch1Shown = shown(phone, '1')
    expect(ch1Shown.map((m) => m.quote).sort()).toEqual(['习惯是自我提升的复利', '每天进步百分之一', '真正的变化', '而不是目标'].sort())
    expect(ch1Shown.find((m) => m.quote === '每天进步百分之一').note).toContain('手机改：desk2')
    expect(ch1Shown.find((m) => m.quote === '真正的变化').uid).toBe(created)

    // ✓4 Restored from "recently deleted" on the computer, the mark comes back to the phone.
    await api('POST', `/marks/${gone.id}/restore`)
    await redownload(phone, book.id)
    expect(shown(phone, '1').find((m) => m.quote === '真正的变化来自系统').uid).toBe(uid.gone)
  }, 30000)
})
