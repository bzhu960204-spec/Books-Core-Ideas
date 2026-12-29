import { describe, expect, it } from 'vitest'
import { BACKUP_VERSION, backupFileName, buildBackup, parseBackup, planRestore, summarizeBackup } from './backup.js'

const state = {
  progress: [
    { bookKey: 'a', chapterKey: '0', scrollRatio: 0.5, updatedAt: '2026-12-01T00:00:00Z' },
    { bookKey: 'b', chapterKey: '1/2', scrollRatio: 1, updatedAt: '2026-12-02T00:00:00Z' },
  ],
  lastRead: [{ bookKey: 'a', chapterKey: '0', chapterTitle: 'c0', scrollRatio: 0.5, updatedAt: '2026-12-01T00:00:00Z' }],
  bookmarks: [{ id: 3, bookKey: 'a', chapterKey: '0', chapterTitle: 'c0', scrollRatio: 0.2, excerpt: 'ex', note: 'n', createdAt: '2026-11-30T00:00:00Z' }],
}
const settings = {
  theme: 'midnight', fontScale: 1.2, lineHeight: 2, readerFont: 'serif', paragraphGap: 1.2, pageMargin: 28,
  keepAwake: false, immersive: false, themeKey: 'midnight', update: () => {},
}

const roundTrip = () => parseBackup(JSON.stringify(buildBackup(state, settings, new Date('2026-12-29T08:00:00Z'))))

describe('buildBackup / parseBackup', () => {
  it('round-trips the reading state and settings, without IDs or functions', () => {
    const backup = roundTrip()
    expect(backup.exportedAt).toBe('2026-12-29T08:00:00.000Z')
    expect(backup.progress).toEqual(state.progress)
    expect(backup.lastRead).toEqual(state.lastRead)
    expect(backup.bookmarks).toEqual([{ bookKey: 'a', chapterKey: '0', chapterTitle: 'c0', scrollRatio: 0.2, excerpt: 'ex', note: 'n', createdAt: '2026-11-30T00:00:00Z' }])
    expect(backup.settings).toEqual({
      theme: 'midnight', fontScale: 1.2, lineHeight: 2, readerFont: 'serif', paragraphGap: 1.2, pageMargin: 28,
      keepAwake: false, immersive: false,
    })
    expect(summarizeBackup(backup)).toEqual({ books: 2, chapters: 2, bookmarks: 1, markEdits: 0 })
  })

  it('rejects files that are not a backup of this app, or from a newer version', () => {
    expect(() => parseBackup('not json')).toThrow('不是 JSON')
    expect(() => parseBackup('{"app":"other"}')).toThrow('不是本 App')
    expect(() => parseBackup(JSON.stringify({ app: 'bci-reader', backupVersion: BACKUP_VERSION + 1 }))).toThrow('升级 App')
  })

  it('drops malformed entries and unknown fields', () => {
    const backup = parseBackup(JSON.stringify({
      app: 'bci-reader', backupVersion: 1,
      progress: [{ bookKey: 'a', chapterKey: '0', scrollRatio: 7, updatedAt: 'x' }, { bookKey: 'a' }],
      bookmarks: [{ id: 99, bookKey: 'a', chapterKey: '0', scrollRatio: 0.1, createdAt: 't', evil: 1 }],
      settings: { theme: 'x', fontScale: 99 },
    }))
    expect(backup.progress).toEqual([])
    expect(backup.lastRead).toEqual([])
    expect(backup.bookmarks).toEqual([{ bookKey: 'a', chapterKey: '0', scrollRatio: 0.1, createdAt: 't', chapterTitle: '', note: '', excerpt: '' }])
    expect(backup.settings).toEqual({ theme: 'x' })
  })
})

describe('planRestore', () => {
  it('restores everything onto an empty phone', () => {
    const plan = planRestore({ progress: [], lastRead: [], bookmarks: [] }, roundTrip())
    expect([plan.progress.length, plan.lastRead.length, plan.bookmarks.length]).toEqual([2, 1, 1])
  })

  it('keeps newer phone progress, adds only missing bookmarks, and is idempotent', () => {
    const backup = roundTrip()
    const phone = {
      progress: [{ bookKey: 'a', chapterKey: '0', scrollRatio: 0.9, updatedAt: '2026-12-20T00:00:00Z' }],
      lastRead: [{ bookKey: 'a', chapterKey: '3', updatedAt: '2026-11-01T00:00:00Z' }],
      bookmarks: [],
    }
    const plan = planRestore(phone, backup)
    expect(plan.progress.map((p) => p.bookKey)).toEqual(['b'])
    expect(plan.lastRead).toEqual(backup.lastRead)
    expect(plan.bookmarks).toHaveLength(1)
    expect(plan.skipped).toEqual({ progress: 1, bookmarks: 0, markEdits: 0 })

    const after = {
      progress: [...phone.progress, ...plan.progress],
      lastRead: plan.lastRead,
      bookmarks: plan.bookmarks.map((b, i) => ({ ...b, id: i + 1 })),
    }
    const again = planRestore(after, backup)
    expect([again.progress.length, again.lastRead.length, again.bookmarks.length]).toEqual([0, 0, 0])
  })

  it('does not add the same bookmark twice from one file', () => {
    const backup = roundTrip()
    const plan = planRestore({ progress: [], lastRead: [], bookmarks: [] }, { ...backup, bookmarks: [...backup.bookmarks, ...backup.bookmarks] })
    expect(plan.bookmarks).toHaveLength(1)
  })
})

describe('backupFileName', () => {
  it('names the file by local date and time', () => {
    expect(backupFileName(new Date(2026, 11, 9, 7, 5))).toBe('bci-reader-backup-20261209-0705.json')
  })
})

// two-way-marks-sync.md §11: version 2 carries the mark edits not yet in a downloaded book.
describe('mark edits in the backup', () => {
  const edit = (uid, editedAt, extra = {}) => ({
    uid, bookKey: 'a', chapterKey: '0', bookTitle: 'A', bookAuthor: '', chapterTitle: 'c0', partTitle: null,
    op: 'update', anchor: { quote: 'q', prefix: 'p', suffix: 's', startOffset: 1, endOffset: 2 },
    note: 'n', baseNote: 'b', explanationHash: null, editedAt, state: 'pending', result: null, ...extra,
  })
  const withEdits = (markEdits) =>
    parseBackup(JSON.stringify(buildBackup({ ...state, markEdits }, settings, new Date('2026-12-29T08:00:00Z'))))

  it('round-trips pending and acknowledged edits and drops malformed ones', () => {
    const edits = [edit('u1', 't1'), edit('u2', 't2', { op: 'create', state: 'acked', result: { status: 'applied' } })]
    const backup = withEdits([...edits, { uid: 'bad', op: 'rename' }, edit('noQuote', 't', { anchor: { quote: ' ' } })])

    expect(backup.markEdits).toEqual(edits)
    expect(summarizeBackup(backup).markEdits).toBe(2)
    expect(parseBackup(JSON.stringify({ app: 'bci-reader', backupVersion: 2, markEdits: [{ ...edit('x', 't'), op: 'merge' }] })).markEdits)
      .toEqual([])
  })

  it('still reads version 1 backups, which have no edits', () => {
    const v1 = parseBackup(JSON.stringify({ app: 'bci-reader', backupVersion: 1, progress: [], bookmarks: [] }))
    expect(v1.markEdits).toEqual([])
    expect(planRestore({ progress: [], lastRead: [], bookmarks: [] }, v1).markEdits).toEqual([])
  })

  it('restores an edit the phone does not have, or has an older one of; keeps the newer phone one', () => {
    const backup = withEdits([edit('new', 't5'), edit('newer', 't5', { note: 'backup' }), edit('older', 't1', { note: 'backup' })])
    const phone = {
      progress: [], lastRead: [], bookmarks: [],
      markEdits: [edit('newer', 't3', { note: 'phone' }), edit('older', 't9', { note: 'phone' })],
    }
    const plan = planRestore(phone, backup)
    expect(plan.markEdits.map((e) => [e.uid, e.note])).toEqual([['new', 'n'], ['newer', 'backup']])
    expect(plan.skipped.markEdits).toBe(1)
  })
})
