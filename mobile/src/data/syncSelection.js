// Choosing which of the computer's books to sync. Books are remembered by bookKey (title +
// author), not the computer's database IDs, which change when a book is re-imported there.
import { bookKey } from './archive.js'

const STORAGE_KEY = 'bci-reader-sync-selection'
export const UNFILED = '\0unfiled'
const SEP = ' / '

/** The computer's books sorted by title, each with its `key` and whether it is `onPhone`. */
export function annotateBooks(remote, localKeys) {
  const local = new Set(localKeys)
  return remote
    .map((b) => {
      const key = bookKey(b.title, b.author)
      return { ...b, key, onPhone: local.has(key) }
    })
    .sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))
}

/**
 * IDs to tick at first: everything on the first sync; afterwards the books chosen last time
 * plus any the computer has gained since (they were never offered, so not declined).
 */
export function initialSelection(books, saved) {
  if (!saved) return new Set(books.map((b) => b.id))
  const selected = new Set(saved.selected)
  const seen = new Set(saved.seen)
  return new Set(books.filter((b) => selected.has(b.key) || !seen.has(b.key)).map((b) => b.id))
}

export function loadSelection(storage = localStorage) {
  try {
    const saved = JSON.parse(storage.getItem(STORAGE_KEY))
    return Array.isArray(saved?.selected) && Array.isArray(saved?.seen) ? saved : null
  } catch {
    return null
  }
}

export function saveSelection(books, selectedIds, storage = localStorage) {
  storage.setItem(STORAGE_KEY, JSON.stringify({
    selected: books.filter((b) => selectedIds.has(b.id)).map((b) => b.key),
    seen: books.map((b) => b.key),
  }))
}

/**
 * Unticks books deleted on the phone for the next sync, so it does not download them again.
 * They stay "seen", so they are not ticked as new either.
 */
export function forgetSelected(bookKeys, storage = localStorage) {
  const saved = loadSelection(storage)
  if (!saved) return
  const gone = new Set(bookKeys)
  storage.setItem(STORAGE_KEY, JSON.stringify({ ...saved, selected: saved.selected.filter((k) => !gone.has(k)) }))
}

/** Every collection (and parent collection) holding a book, as "A / B" labels, sorted. */
export function collectionOptions(books) {
  const labels = new Set()
  for (const b of books) {
    for (const path of b.collectionPaths ?? []) {
      for (let i = 1; i <= path.length; i++) labels.add(path.slice(0, i).join(SEP))
    }
  }
  return [...labels].sort((a, b) => a.localeCompare(b, 'zh-CN'))
}

/** The books matching the search text and in the chosen collection ('' = any, UNFILED = none). */
export function filterBooks(books, { query = '', collection = '' } = {}) {
  const q = query.trim().toLowerCase()
  return books.filter((b) => {
    if (q && !`${b.title}\n${b.author ?? ''}`.toLowerCase().includes(q)) return false
    const paths = (b.collectionPaths ?? []).filter((p) => p.length)
    if (collection === UNFILED) return paths.length === 0
    if (collection) {
      return paths.some((p) => {
        const label = p.join(SEP)
        return label === collection || label.startsWith(collection + SEP)
      })
    }
    return true
  })
}

/** The `ids` for the export: null when every book is chosen, so the computer sends them all. */
export function exportIds(books, selectedIds) {
  const ids = books.filter((b) => selectedIds.has(b.id)).map((b) => b.id)
  return ids.length === books.length ? null : ids
}
