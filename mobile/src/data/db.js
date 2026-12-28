// Local index of the library and (later) reading state, in IndexedDB (plan.md §5).
import { openDB } from 'idb'

const DB_NAME = 'bci-reader'
const DB_VERSION = 1

let dbPromise = null

function db() {
  dbPromise ??= openDB(DB_NAME, DB_VERSION, {
    upgrade(database) {
      database.createObjectStore('books', { keyPath: 'bookKey' })
    },
  })
  return dbPromise
}

export const libraryIndex = {
  async getBook(bookKey) {
    return (await db()).get('books', bookKey)
  },
  async putBook(record) {
    await (await db()).put('books', record)
  },
  async listBooks() {
    const books = await (await db()).getAll('books')
    return books.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))
  },
}
