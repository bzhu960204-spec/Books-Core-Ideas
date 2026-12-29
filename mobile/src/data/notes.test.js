import { describe, expect, it } from 'vitest'
import {
  NOTES_VERSION, collectNotes, ensureNotes, extractNotes, filterNotes, groupNotes, markCopyText, markRef, plainText, sortNotes,
} from './notes.js'

const partsBook = {
  title: 'B', structureType: 'PARTS',
  parts: [
    { title: 'P2', orderIndex: 1, chapters: [{ title: 'c3', orderIndex: 0, favorite: { note: 'fav', createdAt: '2026-01-03' } }] },
    {
      title: 'P1', orderIndex: 0, chapters: [
        { title: 'c2', orderIndex: 1, marks: [{ quote: 'q2a', note: '<p>a &amp; b</p>', createdAt: '2026-01-05' }, { quote: 'q2b' }] },
        { title: 'c1', orderIndex: 0, marks: [{ quote: 'q1', createdAt: '2026-01-01' }], bookmarks: [{ scrollRatio: 0.5, note: 'bm' }] },
      ],
    },
  ],
}

const record = (title, notes) => ({ bookKey: title.toLowerCase(), dirId: `d-${title}`, title, author: 'A', notes })

describe('extractNotes', () => {
  it('lists favorites, marks and bookmarks in reading order with chapter keys and mark positions', () => {
    const notes = extractNotes(partsBook)
    expect(notes.chapterKeys).toEqual(['0/0', '0/1', '1/0'])
    expect(notes.marks.map((m) => [m.chapterKey, m.markIndex, m.quote, m.partTitle])).toEqual([
      ['0/0', 0, 'q1', 'P1'], ['0/1', 0, 'q2a', 'P1'], ['0/1', 1, 'q2b', 'P1'],
    ])
    expect(notes.favorites).toEqual([expect.objectContaining({ chapterKey: '1/0', chapterTitle: 'c3', note: 'fav', order: 2 })])
    expect(notes.bookmarks).toEqual([expect.objectContaining({ chapterKey: '0/0', scrollRatio: 0.5, note: 'bm' })])
  })
})

describe('plainText', () => {
  it('turns note HTML into searchable text', () => {
    expect(plainText('<p>a &amp; b</p><p>c&#x4E2D;&nbsp;d</p>')).toBe('a & b c中 d')
    expect(plainText(null)).toBe('')
  })
})

describe('ensureNotes', () => {
  it('fills in and saves the notes of a record imported before notes existed, once', async () => {
    const saved = []
    const deps = { index: { putBook: async (r) => saved.push(r) }, readBook: async () => partsBook }
    const updated = await ensureNotes({ bookKey: 'b', dirId: 'd' }, deps)
    expect(updated).toMatchObject({ notesVersion: NOTES_VERSION, markCount: 3, favoriteCount: 1 })
    expect(saved).toEqual([updated])

    expect(await ensureNotes(updated, { ...deps, readBook: () => { throw new Error('not again') } })).toBe(updated)
  })
})

describe('collectNotes, filterNotes, sortNotes', () => {
  const b = record('Beta', extractNotes(partsBook))
  const a = record('Alpha', { favorites: [], bookmarks: [], chapterKeys: ['0'], marks: [
    { chapterKey: '0', chapterTitle: 'x', order: 0, markIndex: 0, quote: 'alpha quote', note: '', createdAt: '2026-01-04' },
  ] })
  const phone = [
    { id: 7, bookKey: 'beta', chapterKey: '1/0', chapterTitle: 'c3', scrollRatio: 0.2, createdAt: '2026-01-09' },
    { id: 8, bookKey: 'gone', chapterKey: '0', scrollRatio: 0 },
  ]
  const items = collectNotes([b, a], phone)

  it('keeps phone bookmarks only of books still on the phone, in their chapter\'s place', () => {
    const bookmarks = sortNotes(items.filter((it) => it.type === 'bookmark'))
    expect(bookmarks.map((it) => [it.source, it.chapterKey])).toEqual([['desktop', '0/0'], ['phone', '1/0']])
  })

  it('sorts by book then reading order, or newest first', () => {
    const marks = items.filter((it) => it.type === 'mark')
    expect(sortNotes(marks).map((it) => it.quote)).toEqual(['alpha quote', 'q1', 'q2a', 'q2b'])
    expect(sortNotes(marks, 'recent').map((it) => it.quote).slice(0, 3)).toEqual(['q2a', 'alpha quote', 'q1'])
  })

  it('searches quotes, note text, chapters and book titles, and filters by book', () => {
    expect(filterNotes(items, { query: 'A & B' }).map((it) => it.quote)).toEqual(['q2a'])
    expect(filterNotes(items, { query: 'alpha' }).map((it) => it.quote)).toEqual(['alpha quote'])
    expect(filterNotes(items, { query: 'c3' }).map((it) => it.type).sort()).toEqual(['bookmark', 'favorite'])
    expect(filterNotes(items, { bookKey: 'alpha' })).toHaveLength(1)
  })

  it('groups consecutive items', () => {
    const groups = groupNotes(sortNotes(items.filter((it) => it.type === 'mark')), (it) => it.book.bookKey, (it) => it.book.title)
    expect(groups.map((g) => [g.title, g.items.length])).toEqual([['Alpha', 1], ['Beta', 3]])
  })
})

describe('collectNotes with phone mark edits', () => {
  const book = {
    title: 'U', chapters: [
      { title: 'c0', orderIndex: 0, marks: [{ uid: 'u1', quote: 'kept', note: 'old' }, { uid: 'u2', quote: 'gone' }] },
      { title: 'c1', orderIndex: 1, marks: [{ uid: 'u3', quote: 'later' }] },
    ],
  }
  const r = record('U', extractNotes(book))
  const edit = (uid, op, fields) => ({ uid, op, bookKey: 'u', state: 'pending', editedAt: '2026-12-29T00:00:00Z', ...fields })
  const edits = [
    edit('u1', 'update', { note: '<p>new note</p>', chapterKey: '0' }),
    edit('u2', 'delete', { chapterKey: '0', anchor: { quote: 'gone' } }),
    edit('n1', 'create', { chapterKey: '0', chapterTitle: 'c0', anchor: { quote: 'from the phone' }, note: '' }),
    edit('x', 'create', { bookKey: 'other', chapterKey: '0', anchor: { quote: 'another book' } }),
  ]

  it('shows the edits: new notes searchable, deleted hidden, created ones after their chapter\'s marks', () => {
    const marks = sortNotes(collectNotes([r], [], edits).filter((it) => it.type === 'mark'))
    expect(marks.map((m) => [m.quote, m.chapterKey, markRef(m)])).toEqual([
      ['kept', '0', 'u1'], ['from the phone', '0', 'n1'], ['later', '1', 'u3'],
    ])
    expect(filterNotes(marks, { query: 'new note' }).map((m) => m.uid)).toEqual(['u1'])
  })

  it('names marks without a uid by their position', () => {
    expect(markRef({ markIndex: 2 })).toBe(2)
    expect(extractNotes(partsBook).marks[0].uid).toBeUndefined()
  })
})

describe('markCopyText', () => {
  it('copies the quote, the note as text, and the source', () => {
    expect(markCopyText({ quote: 'Q', note: '<b>N</b>', chapterTitle: 'C' }, 'T')).toBe('Q\n\n笔记：N\n\n——《T》 C')
    expect(markCopyText({ quote: 'Q', note: '' }, 'T')).toBe('Q\n\n——《T》')
  })
})
