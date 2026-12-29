// Read access to the imported library: books, chapters, images, and the collection tree.
import { chaptersOf } from './archive.js'
import { bookProgress, groupProgress } from './bookProgress.js'
import { libraryIndex, markEditStore, readingState, searchStore } from './db.js'
import { BOOKS_DIR } from './importer.js'
import { collectNotes, ensureNotes } from './notes.js'
import { loadSearchEntries } from './search.js'
import { deviceStorage } from './storage.js'
import { forgetSelected } from './syncSelection.js'

const bookCache = new Map()

// The stored book.json with its chapters flattened in reading order. Cached per dirId;
// the importer's result invalidates it (forgetBook).
export async function loadBook(dirId, storage = deviceStorage) {
  if (!bookCache.has(dirId)) {
    const promise = (async () => {
      const record = await libraryIndex.getBookByDir(dirId)
      if (!record) throw new Error('这本书不在书库中')
      const book = JSON.parse(await storage.readText(`${BOOKS_DIR}/${dirId}/book.json`))
      return { record, book, chapters: chaptersOf(book) }
    })()
    bookCache.set(dirId, promise)
    promise.catch(() => bookCache.delete(dirId))
  }
  return bookCache.get(dirId)
}

export function forgetBooks() {
  bookCache.clear()
}

/**
 * The record with `sizeBytes`, the bytes of its book.json and images. Imports record it;
 * books imported before that are measured once and saved.
 */
export async function ensureSize(record, { storage = deviceStorage, index = libraryIndex } = {}) {
  if (typeof record.sizeBytes === 'number') return record
  const updated = { ...record, sizeBytes: await storage.dirSize(`${BOOKS_DIR}/${record.dirId}`) }
  await index.putBook(updated)
  return updated
}

export function imageUrl(dirId, image, storage = deviceStorage) {
  return storage.fileUrl(`${BOOKS_DIR}/${dirId}/images/${image.localFile}`, image.contentType)
}

export async function deleteBook(record, storage = deviceStorage) {
  await storage.remove(`${BOOKS_DIR}/${record.dirId}`)
  await libraryIndex.deleteBook(record.bookKey)
  await searchStore.delete(record.bookKey)
  bookCache.delete(record.dirId)
  forgetSelected([record.bookKey])
}

/**
 * Deletes books from the phone, one at a time; `purgeReading` also removes their progress and
 * bookmarks (kept otherwise, for when a book comes back). Keeps going past a failure.
 * @returns {Promise<{ deleted: number, failed: string[], bytes: number }>}
 */
export async function deleteBooks(records, { purgeReading = false, onProgress } = {}) {
  const result = { deleted: 0, failed: [], bytes: 0 }
  for (const [i, record] of records.entries()) {
    onProgress?.(i, records.length, record.title)
    try {
      await deleteBook(record)
      if (purgeReading) await readingState.deleteBookState(record.bookKey)
      result.deleted++
      result.bytes += record.sizeBytes ?? 0
    } catch {
      result.failed.push(record.title)
    }
  }
  return result
}

const byName = (a, b) => a.name.localeCompare(b.name, 'zh-CN')

/**
 * The collection folders, built from each book's collectionPaths (plan.md §4.1).
 * Returns the root node: { name, path, folders: [node], books: [record] }; books in no
 * collection are listed separately as `unfiled`.
 */
export function buildCollectionTree(books) {
  const root = { name: '', path: [], folders: [], books: [], children: new Map() }
  const unfiled = []
  for (const book of books) {
    const paths = (book.collectionPaths ?? []).filter((p) => p.length)
    if (!paths.length) unfiled.push(book)
    for (const path of paths) {
      let node = root
      for (const name of path) {
        if (!node.children.has(name)) {
          const child = { name, path: [...node.path, name], folders: [], books: [], children: new Map() }
          node.children.set(name, child)
          node.folders.push(child)
        }
        node = node.children.get(name)
      }
      if (!node.books.includes(book)) node.books.push(book)
    }
  }
  const sort = (node) => {
    node.folders.sort(byName)
    node.folders.forEach(sort)
  }
  sort(root)
  return { root, unfiled }
}

export function findFolder(root, path) {
  let node = root
  for (const name of path) {
    node = node.children.get(name)
    if (!node) return null
  }
  return node
}

// Number of distinct books in a folder and all its subfolders.
export function countBooks(node) {
  const seen = new Set()
  const walk = (n) => {
    n.books.forEach((b) => seen.add(b.bookKey))
    n.folders.forEach(walk)
  }
  walk(node)
  return seen.size
}

// The most recently read books still in the library, for "continue reading".
export async function recentBooks(books, limit = 3) {
  const byKey = new Map(books.map((b) => [b.bookKey, b]))
  const recent = await readingState.recentReads(limit + 5)
  return recent.filter((r) => byKey.has(r.bookKey)).slice(0, limit).map((r) => ({ ...r, book: byKey.get(r.bookKey) }))
}

const readBookOf = (storage) => async (record) =>
  JSON.parse(await storage.readText(`${BOOKS_DIR}/${record.dirId}/book.json`))

/** Every book record with its notes and size up to date (computed once for older imports). */
async function listBooksWithNotes(storage) {
  const readBook = readBookOf(storage)
  const records = []
  for (const record of await libraryIndex.listBooks()) {
    // A book whose files are unreadable is still listed.
    const withNotes = await ensureNotes(record, { index: libraryIndex, readBook }).catch(() => record)
    records.push(await ensureSize(withNotes, { storage }).catch(() => withNotes))
  }
  return records
}

/** Every book record with `progress` ({ read, total, started }, see bookProgress.js) and `lastReadAt`. */
export async function listBooksWithProgress(storage = deviceStorage) {
  const [records, entries, lastRead] = await Promise.all([
    listBooksWithNotes(storage), readingState.listAllProgress(), readingState.recentReads(Infinity),
  ])
  const byBook = groupProgress(entries)
  const lastReadAt = new Map(lastRead.map((r) => [r.bookKey, r.updatedAt]))
  return records.map((r) => ({
    ...r, progress: bookProgress(r, byBook.get(r.bookKey)), lastReadAt: lastReadAt.get(r.bookKey) ?? null,
  }))
}

/** Every favorite, mark and bookmark in the library (see notes.js), with the phone's mark edits. */
export async function loadLibraryNotes(storage = deviceStorage) {
  const [records, bookmarks, edits] = await Promise.all([
    listBooksWithNotes(storage), readingState.listAllBookmarks(), markEditStore.listAll(),
  ])
  return collectNotes(records, bookmarks, edits)
}

/** The full-text search index of every book (see search.js), building what is missing. */
export async function loadLibrarySearch(onProgress, storage = deviceStorage) {
  const readBook = readBookOf(storage)
  return loadSearchEntries(await libraryIndex.listBooks(), { store: searchStore, readBook, onProgress })
}
