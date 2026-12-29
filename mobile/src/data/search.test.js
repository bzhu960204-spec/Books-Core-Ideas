// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { normalizeReviewContent } from '@shared/utils/reviewContent.js'
import { findTextRanges, matchOffsets } from '../textFind.js'
import { SEARCH_VERSION, chapterTexts, highlightParts, htmlText, loadSearchEntries, searchLibrary } from './search.js'

const book = {
  title: 'B', structureType: 'CHAPTERS',
  chapters: [
    { title: 'Habit Loop', orderIndex: 0, explanation: { content: '<p>A <b>habit</b> is a loop.</p><p>Habits compound: habit &amp; habit.</p>' } },
    { title: '复利', orderIndex: 1, explanation: { content: '## 标题\n\n习惯是**复利**的结果，复利需要时间。' } },
    { title: 'Empty', orderIndex: 2 },
  ],
}
const record = { bookKey: 'b', dirId: 'd', title: 'B', importedAt: '2026-12-29T00:00:00Z' }
const entries = [{ record, entry: { chapters: chapterTexts(book) } }]

function rendered(content) {
  const div = document.createElement('div')
  div.innerHTML = normalizeReviewContent(content)
  return div
}

describe('chapterTexts', () => {
  it('stores exactly the text the reader renders, so match positions agree', () => {
    for (const c of book.chapters.filter((ch) => ch.explanation)) {
      const div = rendered(c.explanation.content)
      const text = htmlText(normalizeReviewContent(c.explanation.content))
      expect(text).toBe(div.textContent)
      for (const q of ['habit', '复利']) {
        expect(findTextRanges(div, q).length).toBe(matchOffsets(text, q).length)
      }
    }
    expect(chapterTexts(book)[2]).toMatchObject({ chapterKey: '2', title: 'Empty', text: '' })
  })
})

describe('findTextRanges', () => {
  it('finds case-insensitive matches that span elements', () => {
    const div = document.createElement('div')
    div.innerHTML = '<p>Hel<b>LO</b> world, hello</p>'
    expect(findTextRanges(div, 'hello').map((r) => r.toString())).toEqual(['HelLO', 'hello'])
    expect(findTextRanges(div, '')).toEqual([])
  })
})

describe('searchLibrary', () => {
  it('lists matching chapters with counts and numbered snippets', () => {
    const [result] = searchLibrary(entries, ' Habit ')
    expect(result.chapters.map((c) => [c.chapterKey, c.titleMatch, c.count])).toEqual([['0', true, 4]])
    expect(result.chapters[0].snippets.map((s) => [s.n, s.match])).toEqual([[0, 'habit'], [1, 'Habit'], [2, 'habit']])
    expect(result.count).toBe(4)
  })

  it('finds Chinese text and chapter titles without text matches', () => {
    expect(searchLibrary(entries, '复利')[0].chapters.map((c) => [c.title, c.count])).toEqual([['复利', 2]])
    expect(searchLibrary(entries, 'empty')[0].chapters.map((c) => [c.title, c.count, c.titleMatch])).toEqual([['Empty', 0, true]])
    expect(searchLibrary(entries, 'nothing here')).toEqual([])
    expect(searchLibrary(entries, '  ')).toEqual([])
  })

  it('cuts snippets around the match and marks the cut with an ellipsis', () => {
    const long = { record, entry: { chapters: [{ chapterKey: '0', title: 't', text: `${'a'.repeat(100)}NEEDLE${'b'.repeat(100)}` }] } }
    const [s] = searchLibrary([long], 'needle')[0].chapters[0].snippets
    expect(s.before).toBe(`…${'a'.repeat(40)}`)
    expect(s.match).toBe('NEEDLE')
    expect(s.after).toBe(`${'b'.repeat(40)}…`)
  })
})

describe('highlightParts', () => {
  it('splits text around every match', () => {
    expect(highlightParts('Habit loop habit', 'habit')).toEqual([
      { text: 'Habit', hit: true }, { text: ' loop ', hit: false }, { text: 'habit', hit: true },
    ])
  })
})

describe('loadSearchEntries', () => {
  it('builds missing or outdated entries, reuses current ones, and skips unreadable books', async () => {
    const stored = new Map([
      ['fresh', { bookKey: 'fresh', importedAt: 't1', version: SEARCH_VERSION, chapters: [] }],
      ['old', { bookKey: 'old', importedAt: 't0', version: SEARCH_VERSION, chapters: [] }],
    ])
    const store = { get: async (k) => stored.get(k), put: async (e) => stored.set(e.bookKey, e) }
    const read = []
    const readBook = async (r) => {
      read.push(r.bookKey)
      if (r.bookKey === 'broken') throw new Error('gone')
      return book
    }
    const records = [
      { bookKey: 'fresh', importedAt: 't1' }, { bookKey: 'old', importedAt: 't1' },
      { bookKey: 'new', importedAt: 't1' }, { bookKey: 'broken', importedAt: 't1' },
    ]
    const result = await loadSearchEntries(records, { store, readBook })
    expect(read).toEqual(['old', 'new', 'broken'])
    expect(result.map((e) => e.record.bookKey).sort()).toEqual(['fresh', 'new', 'old'])
    expect(stored.get('old').chapters).toHaveLength(3)
  })
})
