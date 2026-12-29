import { describe, expect, it } from 'vitest'
import { READ_THRESHOLD, bookProgress, groupProgress, recentChapters } from './bookProgress.js'
import { extractNotes } from './notes.js'

const book = {
  title: 'B', structureType: 'CHAPTERS',
  chapters: [
    { title: 'a', orderIndex: 0, explanation: { content: 'x' } },
    { title: 'b', orderIndex: 1, explanation: { content: 'y' } },
    { title: 'no text', orderIndex: 2 },
    { title: 'c', orderIndex: 3, explanation: { content: 'z' } },
  ],
}
const record = { bookKey: 'k', notes: extractNotes(book) }
const p = (chapterKey, scrollRatio) => ({ bookKey: 'k', chapterKey, scrollRatio })

describe('bookProgress', () => {
  it('counts chapters with an explanation read to the threshold', () => {
    expect(record.notes.readableKeys).toEqual(['0', '1', '3'])
    expect(bookProgress(record, [p('0', 1), p('1', READ_THRESHOLD - 0.01), p('2', 1), p('3', READ_THRESHOLD)]))
      .toEqual({ read: 2, total: 3, started: true })
  })

  it('is not started until a chapter is opened, and ignores chapters no longer in the book', () => {
    expect(bookProgress(record, [])).toEqual({ read: 0, total: 3, started: false })
    expect(bookProgress(record, [p('9', 1)])).toEqual({ read: 0, total: 3, started: false })
    expect(bookProgress({ bookKey: 'k' }, [])).toBeNull()
  })

  it('counts every chapter when none has an explanation', () => {
    const bare = { notes: extractNotes({ structureType: 'CHAPTERS', chapters: [{ title: 'a' }, { title: 'b' }] }) }
    expect(bookProgress(bare, new Map([['0', p('0', 1)]]))).toEqual({ read: 1, total: 2, started: true })
  })
})

describe('groupProgress', () => {
  it('groups entries by book, then chapter', () => {
    const byBook = groupProgress([p('0', 0.5), { bookKey: 'other', chapterKey: '0', scrollRatio: 1 }])
    expect([...byBook.keys()]).toEqual(['k', 'other'])
    expect(byBook.get('k').get('0').scrollRatio).toBe(0.5)
  })
})

describe('recentChapters', () => {
  const at = (chapterKey, updatedAt) => ({ ...p(chapterKey, 0.5), updatedAt })
  const progress = new Map([
    ['0', at('0', '2026-01-01T10:00:00Z')],
    ['1', at('1', '2026-01-03T10:00:00Z')],
    ['3', at('3', '2026-01-02T10:00:00Z')],
    ['9', at('9', '2026-01-04T10:00:00Z')],
  ])

  it('lists the most recently read chapters but the one to continue, and only chapters still in the book', () => {
    const known = new Set(['0', '1', '3'])
    expect(recentChapters(progress, { exclude: '1', known }).map((e) => e.chapterKey)).toEqual(['3', '0'])
    expect(recentChapters(progress, { known, limit: 1 }).map((e) => e.chapterKey)).toEqual(['1'])
    expect(recentChapters([], { exclude: '1' })).toEqual([])
  })
})
