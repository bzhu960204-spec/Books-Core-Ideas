import { describe, expect, it } from 'vitest'
import { formatSize } from '../util.js'
import { chaptersOf } from './archive.js'
import { buildCollectionTree, countBooks, ensureSize, findFolder } from './library.js'

describe('ensureSize', () => {
  it('measures a book imported before sizes were recorded, once', async () => {
    const saved = []
    const deps = {
      storage: { dirSize: async (path) => (path === 'books/d1' ? 2048 : 0) },
      index: { putBook: async (r) => saved.push(r) },
    }
    const updated = await ensureSize({ bookKey: 'k', dirId: 'd1' }, deps)
    expect(updated.sizeBytes).toBe(2048)
    expect(saved).toEqual([updated])
    expect(await ensureSize(updated, { ...deps, storage: { dirSize: () => { throw new Error('again') } } })).toBe(updated)
  })
})

describe('formatSize', () => {
  it('uses KB below a megabyte, MB below a gigabyte', () => {
    expect(formatSize(100)).toBe('1 KB')
    expect(formatSize(820 * 1024)).toBe('820 KB')
    expect(formatSize(12.34 * 1024 * 1024)).toBe('12.3 MB')
    expect(formatSize(1.5 * 1024 ** 3)).toBe('1.50 GB')
  })
})

const book = (bookKey, collectionPaths) => ({ bookKey, title: bookKey, collectionPaths })

describe('buildCollectionTree', () => {
  it('nests folders by path, merges shared prefixes, and lists books in no collection', () => {
    const a = book('a', [['心理学', '习惯'], ['待读']])
    const b = book('b', [['心理学']])
    const c = book('c', [])
    const { root, unfiled } = buildCollectionTree([a, b, c])

    expect(root.folders.map((f) => f.name)).toEqual(['待读', '心理学'].sort((x, y) => x.localeCompare(y, 'zh-CN')))
    const psych = findFolder(root, ['心理学'])
    expect(psych.books).toEqual([b])
    expect(findFolder(root, ['心理学', '习惯']).books).toEqual([a])
    expect(countBooks(psych)).toBe(2)
    expect(findFolder(root, ['心理学', '没有'])).toBeNull()
    expect(unfiled).toEqual([c])
  })

  it('counts a book once when it is in a folder and one of its subfolders', () => {
    const a = book('a', [['x'], ['x', 'y']])
    const { root } = buildCollectionTree([a])
    expect(countBooks(findFolder(root, ['x']))).toBe(1)
  })
})

describe('chaptersOf', () => {
  it('orders parts and chapters by orderIndex and keys them by position', () => {
    const parts = [
      { title: 'P2', orderIndex: 5, chapters: [{ title: 'c', orderIndex: 0 }] },
      { title: 'P1', orderIndex: 1, chapters: [{ title: 'b', orderIndex: 9 }, { title: 'a', orderIndex: 2 }] },
    ]
    const result = chaptersOf({ structureType: 'PARTS', parts })
    expect(result.map((c) => [c.key, c.chapter.title, c.part.title])).toEqual([
      ['0/0', 'a', 'P1'], ['0/1', 'b', 'P1'], ['1/0', 'c', 'P2'],
    ])
    expect(chaptersOf({ structureType: 'CHAPTERS', chapters: [{ title: 'y', orderIndex: 1 }, { title: 'x', orderIndex: 0 }] })
      .map((c) => [c.key, c.chapter.title])).toEqual([['0', 'x'], ['1', 'y']])
  })
})
