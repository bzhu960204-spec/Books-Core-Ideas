import { describe, expect, it } from 'vitest'
import { filterByStatus, loadShelfPrefs, saveShelfPrefs, sortBooks, statusCounts } from './shelf.js'

const books = [
  { bookKey: 'b', title: 'Beta', importedAt: '2026-12-03', lastReadAt: null, readingStatus: 'READING' },
  { bookKey: 'a', title: 'Alpha', importedAt: '2026-12-01', lastReadAt: '2026-12-20', readingStatus: 'FINISHED' },
  { bookKey: 'c', title: 'Gamma', importedAt: '2026-12-02', lastReadAt: '2026-12-25', readingStatus: null },
  { bookKey: 'd', title: 'Delta', importedAt: '2026-12-04', lastReadAt: null, readingStatus: 'READING' },
]
const keys = (list) => list.map((b) => b.bookKey)

function memoryStorage() {
  const data = new Map()
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }
}

describe('sortBooks', () => {
  it('puts recently read books first and never-read books after, by title', () => {
    expect(keys(sortBooks(books, 'recent'))).toEqual(['c', 'a', 'b', 'd'])
  })

  it('sorts by title, or newest import first', () => {
    expect(keys(sortBooks(books, 'title'))).toEqual(['a', 'b', 'd', 'c'])
    expect(keys(sortBooks(books, 'imported'))).toEqual(['d', 'b', 'c', 'a'])
    expect(keys(books)).toEqual(['b', 'a', 'c', 'd'])
  })

  it('sorts the largest books first, unknown sizes last', () => {
    const sized = books.map((b, i) => ({ ...b, sizeBytes: [500, 900, undefined, 100][i] }))
    expect(keys(sortBooks(sized, 'size'))).toEqual(['a', 'b', 'd', 'c'])
  })
})

describe('status filter', () => {
  it('keeps books with the status, books without one for "", or all', () => {
    expect(keys(filterByStatus(books, 'READING'))).toEqual(['b', 'd'])
    expect(keys(filterByStatus(books, ''))).toEqual(['c'])
    expect(filterByStatus(books, 'all')).toBe(books)
  })

  it('offers only statuses that some book has, with counts', () => {
    expect(statusCounts(books).map((s) => [s.id, s.count])).toEqual([['READING', 2], ['FINISHED', 1], ['', 1]])
  })
})

describe('shelf preferences', () => {
  it('round-trips, and falls back to the defaults for unknown or corrupt values', () => {
    const storage = memoryStorage()
    expect(loadShelfPrefs(storage)).toEqual({ sort: 'recent', status: 'all' })
    saveShelfPrefs({ sort: 'title', status: '' }, storage)
    expect(loadShelfPrefs(storage)).toEqual({ sort: 'title', status: '' })
    storage.setItem('bci-reader-shelf', '{"sort":"pages","status":"LOST"}')
    expect(loadShelfPrefs(storage)).toEqual({ sort: 'recent', status: 'all' })
    storage.setItem('bci-reader-shelf', 'oops')
    expect(loadShelfPrefs(storage)).toEqual({ sort: 'recent', status: 'all' })
  })
})
