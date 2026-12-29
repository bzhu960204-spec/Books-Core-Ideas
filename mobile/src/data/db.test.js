import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { readingState } from './db.js'

describe('readingState.deleteBookState', () => {
  it("removes one book's progress, last-read chapter and bookmarks, and nothing else", async () => {
    await readingState.saveProgress('gone', '0', 0.5, 'c0')
    await readingState.saveProgress('gone', '1/2', 1, 'c1')
    await readingState.saveProgress('kept', '0', 0.3, 'k0')
    await readingState.addBookmark({ bookKey: 'gone', chapterKey: '0', scrollRatio: 0.1, note: '' })
    await readingState.addBookmark({ bookKey: 'kept', chapterKey: '0', scrollRatio: 0.2, note: '' })

    await readingState.deleteBookState('gone')

    expect((await readingState.listProgress('gone')).size).toBe(0)
    expect(await readingState.getLastRead('gone')).toBeUndefined()
    expect(await readingState.listBookmarks('gone')).toEqual([])
    expect((await readingState.listProgress('kept')).size).toBe(1)
    expect(await readingState.getLastRead('kept')).toMatchObject({ chapterKey: '0' })
    expect(await readingState.listBookmarks('kept')).toHaveLength(1)
  })
})
