// Local index of the library and the phone-only reading state, in IndexedDB (plan.md §5).
// Everything is keyed by bookKey + chapterKey rather than database IDs, so it survives
// re-importing a book (plan.md §4.2).
import { openDB } from 'idb'

const DB_NAME = 'bci-reader'
const DB_VERSION = 4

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
      // Full-text search: each book's chapter texts, rebuilt when the book is imported again.
      if (oldVersion < 3) database.createObjectStore('searchText', { keyPath: 'bookKey' })
      // Marks edited on the phone, waiting to be sent to the computer (markEdits.js).
      if (oldVersion < 4) {
        const edits = database.createObjectStore('markEdits', { keyPath: 'uid' })
        edits.createIndex('bookKey', 'bookKey')
      }
    },
  })
  return dbPromise
}

/** The phone's pending mark edits, one record per mark uid (markEdits.js). */
export const markEditStore = {
  async get(uid) {
    return (await db()).get('markEdits', uid)
  },
  async listByBook(bookKey) {
    return (await db()).getAllFromIndex('markEdits', 'bookKey', bookKey)
  },
  async listAll() {
    return (await db()).getAll('markEdits')
  },
  /**
   * Replaces the mark's record with `change(current)` in one transaction; null deletes it.
   * @returns the new record (or null)
   */
  async update(uid, change) {
    const tx = (await db()).transaction('markEdits', 'readwrite')
    const store = tx.objectStore('markEdits')
    const next = change(await store.get(uid))
    if (next) await store.put(next)
    else await store.delete(uid)
    await tx.done
    return next ?? null
  },
  async put(record) {
    await (await db()).put('markEdits', record)
  },
  async putAll(records) {
    const tx = (await db()).transaction('markEdits', 'readwrite')
    await Promise.all([...records.map((r) => tx.store.put(r)), tx.done])
  },
  /** After a book was downloaded again: its acknowledged edits are in the new book.json. */
  async deleteAcked(bookKey) {
    const tx = (await db()).transaction('markEdits', 'readwrite')
    const all = await tx.store.index('bookKey').getAll(bookKey)
    await Promise.all([...all.filter((e) => e.state === 'acked').map((e) => tx.store.delete(e.uid)), tx.done])
  },
}

export const searchStore = {
  async get(bookKey) {
    return (await db()).get('searchText', bookKey)
  },
  async put(entry) {
    await (await db()).put('searchText', entry)
  },
  async delete(bookKey) {
    await (await db()).delete('searchText', bookKey)
  },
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
  async listAllProgress() {
    return (await db()).getAll('progress')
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
  async listAllBookmarks() {
    return (await db()).getAll('bookmarks')
  },
  async addBookmark(bookmark) {
    return (await db()).add('bookmarks', { ...bookmark, createdAt: new Date().toISOString() })
  },
  async deleteBookmark(id) {
    await (await db()).delete('bookmarks', id)
  },
  /** Removes a book's progress, last-read chapter and phone bookmarks. */
  async deleteBookState(bookKey) {
    const tx = (await db()).transaction(['progress', 'lastRead', 'bookmarks'], 'readwrite')
    const bookmarkIds = await tx.objectStore('bookmarks').index('bookKey').getAllKeys(bookKey)
    await Promise.all([
      tx.objectStore('progress').delete(IDBKeyRange.bound([bookKey, ''], [bookKey, '\uffff'])),
      tx.objectStore('lastRead').delete(bookKey),
      ...bookmarkIds.map((id) => tx.objectStore('bookmarks').delete(id)),
      tx.done,
    ])
  },
  /** Every progress, last-read and bookmark record, for a backup. */
  async exportAll() {
    const database = await db()
    const [progress, lastRead, bookmarks] = await Promise.all([
      database.getAll('progress'), database.getAll('lastRead'), database.getAll('bookmarks'),
    ])
    return { progress, lastRead, bookmarks }
  },
  /** Writes a restore plan (backup.js planRestore) in one transaction. */
  async importAll({ progress, lastRead, bookmarks }) {
    const tx = (await db()).transaction(['progress', 'lastRead', 'bookmarks'], 'readwrite')
    await Promise.all([
      ...progress.map((p) => tx.objectStore('progress').put(p)),
      ...lastRead.map((r) => tx.objectStore('lastRead').put(r)),
      ...bookmarks.map((b) => tx.objectStore('bookmarks').add(b)),
      tx.done,
    ])
  },
}
