import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { describe, expect, it } from 'vitest'
import { libraryIndex, markEditStore, readingState, searchStore } from './db.js'

// A database as version 3 of the app left it (before markEdits), with data in every store.
async function versionThreeDatabase() {
  const old = await openDB('bci-reader', 3, {
    upgrade(database) {
      const books = database.createObjectStore('books', { keyPath: 'bookKey' })
      books.createIndex('dirId', 'dirId', { unique: true })
      database.createObjectStore('progress', { keyPath: ['bookKey', 'chapterKey'] })
      database.createObjectStore('lastRead', { keyPath: 'bookKey' })
      database.createObjectStore('bookmarks', { keyPath: 'id', autoIncrement: true }).createIndex('bookKey', 'bookKey')
      database.createObjectStore('searchText', { keyPath: 'bookKey' })
    },
  })
  await old.put('books', { bookKey: 'b', dirId: 'd1', title: '原子习惯' })
  await old.put('progress', { bookKey: 'b', chapterKey: '0', scrollRatio: 0.4, updatedAt: '2026-12-01' })
  await old.put('lastRead', { bookKey: 'b', chapterKey: '0', updatedAt: '2026-12-01' })
  await old.add('bookmarks', { bookKey: 'b', chapterKey: '0', scrollRatio: 0.2, createdAt: '2026-12-02' })
  await old.put('searchText', { bookKey: 'b', chapters: [] })
  old.close()
}

describe('upgrading the database to version 4', () => {
  it('keeps every earlier store\'s data and adds the mark edits', async () => {
    await versionThreeDatabase()

    expect(await libraryIndex.getBookByDir('d1')).toMatchObject({ title: '原子习惯' })
    expect((await readingState.listProgress('b')).get('0')).toMatchObject({ scrollRatio: 0.4 })
    expect(await readingState.getLastRead('b')).toMatchObject({ chapterKey: '0' })
    expect(await readingState.listBookmarks('b')).toHaveLength(1)
    expect(await searchStore.get('b')).toMatchObject({ bookKey: 'b' })

    await markEditStore.update('u1', () => ({ uid: 'u1', bookKey: 'b', op: 'update', state: 'acked' }))
    await markEditStore.update('u2', () => ({ uid: 'u2', bookKey: 'b', op: 'create', state: 'pending' }))
    await markEditStore.update('u3', () => ({ uid: 'u3', bookKey: 'c', op: 'delete', state: 'acked' }))
    expect((await markEditStore.listByBook('b')).map((e) => e.uid)).toEqual(['u1', 'u2'])

    await markEditStore.deleteAcked('b')
    expect((await markEditStore.listAll()).map((e) => e.uid)).toEqual(['u2', 'u3'])
    expect(await markEditStore.update('u2', () => null)).toBeNull()
    expect(await markEditStore.get('u2')).toBeUndefined()
  })
})
