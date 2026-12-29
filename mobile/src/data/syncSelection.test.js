import { describe, expect, it } from 'vitest'
import { bookKey } from './archive.js'
import {
  UNFILED, annotateBooks, collectionOptions, exportIds, filterBooks, forgetSelected, initialSelection, loadSelection, saveSelection,
} from './syncSelection.js'

const remote = [
  { id: 2, title: 'Beta', author: 'B', collectionPaths: [['Shelf', 'Sub']] },
  { id: 1, title: 'Alpha', author: 'A', collectionPaths: [] },
  { id: 3, title: 'Gamma', author: 'C', collectionPaths: [['Other']] },
]

function memoryStorage() {
  const data = new Map()
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }
}

describe('annotateBooks', () => {
  it('sorts by title and marks books already on the phone by title and author', () => {
    const books = annotateBooks(remote, [bookKey(' alpha ', 'A')])
    expect(books.map((b) => [b.id, b.onPhone])).toEqual([[1, true], [2, false], [3, false]])
  })
})

describe('initialSelection', () => {
  const books = annotateBooks(remote, [])

  it('ticks every book on the first sync', () => {
    expect([...initialSelection(books, null)].sort()).toEqual([1, 2, 3])
  })

  it('keeps last time\'s choice by book key and ticks books the computer has gained since', () => {
    const storage = memoryStorage()
    saveSelection(books.filter((b) => b.id !== 3), new Set([1]), storage)
    // The computer re-imported Alpha (new ID); Gamma is new to this phone's list.
    const later = annotateBooks([{ ...remote[1], id: 9 }, remote[0], remote[2]], [])
    expect([...initialSelection(later, loadSelection(storage))].sort()).toEqual([3, 9])
  })

  it('ignores a corrupt saved choice', () => {
    const storage = memoryStorage()
    storage.setItem('bci-reader-sync-selection', '{oops')
    expect(loadSelection(storage)).toBeNull()
  })

  it('unticks books deleted on the phone without treating them as new', () => {
    const storage = memoryStorage()
    saveSelection(books, new Set([1, 2, 3]), storage)
    forgetSelected([books.find((b) => b.id === 2).key], storage)
    expect([...initialSelection(books, loadSelection(storage))].sort()).toEqual([1, 3])
    forgetSelected(['x'], memoryStorage())
  })
})

describe('filtering', () => {
  const books = annotateBooks(remote, [])

  it('offers every collection and parent collection', () => {
    expect(collectionOptions(books)).toEqual(['Other', 'Shelf', 'Shelf / Sub'])
  })

  it('filters by search text, collection (including subcollections) and unfiled', () => {
    expect(filterBooks(books, { query: 'GAM' }).map((b) => b.id)).toEqual([3])
    expect(filterBooks(books, { query: 'b' }).map((b) => b.id)).toEqual([2])
    expect(filterBooks(books, { collection: 'Shelf' }).map((b) => b.id)).toEqual([2])
    expect(filterBooks(books, { collection: 'Shelf / S' })).toEqual([])
    expect(filterBooks(books, { collection: UNFILED }).map((b) => b.id)).toEqual([1])
  })
})

describe('exportIds', () => {
  const books = annotateBooks(remote, [])

  it('asks for every book (null) when all are chosen, otherwise for the chosen IDs', () => {
    expect(exportIds(books, new Set([1, 2, 3]))).toBeNull()
    expect(exportIds(books, new Set([3, 1]))).toEqual([1, 3])
  })
})
