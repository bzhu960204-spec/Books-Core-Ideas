// How far through a book the reader is (improvement-roadmap.md #11), from the per-chapter
// progress the reader saves (db.js progress).

/** A chapter read to here (or one that fits on the screen) counts as read. */
export const READ_THRESHOLD = 0.9

/**
 * { read, total, started } for a book record with notes (notes.js) and its progress entries
 * (a Map or array of { chapterKey, scrollRatio }). Chapters without an explanation have nothing
 * to read, so they count only when no chapter has one.
 */
export function bookProgress(record, progress) {
  const notes = record.notes
  if (!notes) return null
  const keys = notes.readableKeys?.length ? notes.readableKeys : notes.chapterKeys
  const byKey = progress instanceof Map ? progress : new Map((progress ?? []).map((p) => [p.chapterKey, p]))
  let read = 0
  let started = false
  for (const key of keys) {
    const ratio = byKey.get(key)?.scrollRatio
    if (ratio === undefined) continue
    started = true
    if (ratio >= READ_THRESHOLD) read++
  }
  return { read, total: keys.length, started }
}

/** Progress entries grouped by book: Map<bookKey, Map<chapterKey, entry>>. */
export function groupProgress(entries) {
  const byBook = new Map()
  for (const p of entries) {
    if (!byBook.has(p.bookKey)) byBook.set(p.bookKey, new Map())
    byBook.get(p.bookKey).set(p.chapterKey, p)
  }
  return byBook
}

/**
 * The book's other recently read chapters, for "最近也读过" under 继续阅读: the most recently
 * read first, leaving out `exclude` (the 继续阅读 chapter) and chapters no longer in the book
 * (`known`). Progress is saved only for real reading (engagement.js), so these are a way back
 * if a visit was taken for reading by mistake.
 */
export function recentChapters(progress, { exclude = null, known = null, limit = 2 } = {}) {
  const entries = progress instanceof Map ? [...progress.values()] : (progress ?? [])
  return entries
    .filter((p) => p.chapterKey !== exclude && (!known || known.has(p.chapterKey)))
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
    .slice(0, limit)
}
