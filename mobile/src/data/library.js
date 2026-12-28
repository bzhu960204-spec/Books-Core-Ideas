// Read access to the imported library: books, chapters, images, and the collection tree.
import { chaptersOf } from './archive.js'
import { libraryIndex, readingState } from './db.js'
import { BOOKS_DIR } from './importer.js'
import { deviceStorage } from './storage.js'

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

export function imageUrl(dirId, image, storage = deviceStorage) {
  return storage.fileUrl(`${BOOKS_DIR}/${dirId}/images/${image.localFile}`, image.contentType)
}

export async function deleteBook(record, storage = deviceStorage) {
  await storage.remove(`${BOOKS_DIR}/${record.dirId}`)
  await libraryIndex.deleteBook(record.bookKey)
  bookCache.delete(record.dirId)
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
