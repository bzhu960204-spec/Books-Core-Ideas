// Sorting and filtering the bookshelf (improvement-roadmap.md #10). The choice is kept in
// localStorage so the shelf opens the way it was left.

const STORAGE_KEY = 'bci-reader-shelf'

export const SORTS = [
  { id: 'recent', label: '最近阅读' },
  { id: 'title', label: '书名' },
  { id: 'imported', label: '导入时间' },
  { id: 'size', label: '占用空间' },
]

/** Reading statuses as set on the computer; '' is a book without one. */
export const STATUS_FILTERS = [
  { id: 'READING', label: '在读' },
  { id: 'WANT_TO_READ', label: '想读' },
  { id: 'FINISHED', label: '读完' },
  { id: '', label: '未设置' },
]

const DEFAULTS = { sort: 'recent', status: 'all' }

export function loadShelfPrefs(storage = localStorage) {
  try {
    const saved = JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}')
    return {
      sort: SORTS.some((s) => s.id === saved.sort) ? saved.sort : DEFAULTS.sort,
      status: saved.status === 'all' || STATUS_FILTERS.some((f) => f.id === saved.status) ? saved.status : DEFAULTS.status,
    }
  } catch {
    return { ...DEFAULTS }
  }
}

export function saveShelfPrefs(prefs, storage = localStorage) {
  storage.setItem(STORAGE_KEY, JSON.stringify(prefs))
}

const byTitle = (a, b) => a.title.localeCompare(b.title, 'zh-CN')

/**
 * Books in the chosen order: 'recent' by last read (`lastReadAt`), never-read books after by
 * title; 'imported' newest first; 'size' largest first (`sizeBytes`); 'title' by title.
 */
export function sortBooks(books, sort) {
  const sorted = [...books]
  if (sort === 'recent') {
    return sorted.sort((a, b) => (b.lastReadAt ?? '').localeCompare(a.lastReadAt ?? '') || byTitle(a, b))
  }
  if (sort === 'imported') {
    return sorted.sort((a, b) => (b.importedAt ?? '').localeCompare(a.importedAt ?? '') || byTitle(a, b))
  }
  if (sort === 'size') {
    return sorted.sort((a, b) => (b.sizeBytes ?? 0) - (a.sizeBytes ?? 0) || byTitle(a, b))
  }
  return sorted.sort(byTitle)
}

const statusOf = (book) => book.readingStatus ?? ''

/** Books with this reading status ('all' keeps every book). */
export function filterByStatus(books, status) {
  return status === 'all' ? books : books.filter((b) => statusOf(b) === status)
}

/** The status filters that match at least one book, with their counts. */
export function statusCounts(books) {
  return STATUS_FILTERS
    .map((f) => ({ ...f, count: books.filter((b) => statusOf(b) === f.id).length }))
    .filter((f) => f.count > 0)
}
