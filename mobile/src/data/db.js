// Local index of the library and the phone-only reading state, in IndexedDB (plan.md §5).
// Everything is keyed by bookKey + chapterKey rather than database IDs, so it survives
// re-importing a book (plan.md §4.2).
import { openDB } from 'idb'

const DB_NAME = 'bci-reader'
const DB_VERSION = 2

let dbPromise = null

function db() {
  dbPromise ??= openDB(DB_NAME, DB_VERSION, {
    upgrade(database, oldVersion, _newVersion, tx) {
      if (oldVersion < 1) database.createObjectStore('books', { keyPath: 'bookKey' })
      if (oldVersion < 2) {
        tx.objectStore('books').createIndex('dirId', 'dirId', { unique: true })
        database.createObjectStore('progress', { keyPath: ['bookKey', 'chapterKey'] })
        database.createObjectStore('lastRead', { keyPath: 'bookKey' })
        const bookmarks = database.createObjectStore('bookmarks', { keyPath: 'id', autoIncrement: true })
        bookmarks.createIndex('bookKey', 'bookKey')
      }
    },
  })
  return dbPromise
}

export const libraryIndex = {
  async getBook(bookKey) {
    return (await db()).get('books', bookKey)
  },
  async getBookByDir(dirId) {
    return (await db()).getFromIndex('books', 'dirId', dirId)
  },
  async putBook(record) {
    await (await db()).put('books', record)
  },
  async deleteBook(bookKey) {
    await (await db()).delete('books', bookKey)
  },
  async listBooks() {
    const books = await (await db()).getAll('books')
    return books.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))
  },
}

export const readingState = {
  async listProgress(bookKey) {
    const all = await (await db()).getAll('progress', IDBKeyRange.bound([bookKey, ''], [bookKey, '\uffff']))
    return new Map(all.map((p) => [p.chapterKey, p]))
  },
  async getProgress(bookKey, chapterKey) {
    return (await db()).get('progress', [bookKey, chapterKey])
  },
  // Saves where the reader is in a chapter and makes it the book's last-read chapter.
  async saveProgress(bookKey, chapterKey, scrollRatio, chapterTitle) {
    const tx = (await db()).transaction(['progress', 'lastRead'], 'readwrite')
    const updatedAt = new Date().toISOString()
    await Promise.all([
      tx.objectStore('progress').put({ bookKey, chapterKey, scrollRatio, updatedAt }),
      tx.objectStore('lastRead').put({ bookKey, chapterKey, chapterTitle, scrollRatio, updatedAt }),
      tx.done,
    ])
  },
  async getLastRead(bookKey) {
    return (await db()).get('lastRead', bookKey)
  },
  async recentReads(limit = 3) {
    const all = await (await db()).getAll('lastRead')
    return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit)
  },
  async listBookmarks(bookKey) {
    const all = await (await db()).getAllFromIndex('bookmarks', 'bookKey', bookKey)
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  },
  async addBookmark(bookmark) {
    return (await db()).add('bookmarks', { ...bookmark, createdAt: new Date().toISOString() })
  },
  async deleteBookmark(id) {
    await (await db()).delete('bookmarks', id)
  },
}
