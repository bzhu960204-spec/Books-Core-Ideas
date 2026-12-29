// Favorites, marks and bookmarks gathered across chapters and books (the "notes" views).
// The importer stores each book's notes in its index record, so listing them never has to
// read every book.json; records imported before that are filled in on first use.
import { chaptersOf } from './archive.js'
import { applyMarkEdits } from './markEdits.js'

// 3: marks carry their uid (two-way-marks-sync.md), so phone edits can be laid over them.
export const NOTES_VERSION = 3

/**
 * A book's desktop notes in reading order; `markIndex` is the mark's position in its chapter,
 * `uid` its permanent id (absent in books exported by an older desktop).
 * Also the chapter keys in order, and those with an explanation (`readableKeys`), for progress.
 */
export function extractNotes(book) {
  const favorites = []
  const marks = []
  const bookmarks = []
  const chapterKeys = []
  const readableKeys = []
  chaptersOf(book).forEach(({ chapter, part, key }, order) => {
    chapterKeys.push(key)
    if (chapter.explanation?.content) readableKeys.push(key)
    const where = { chapterKey: key, chapterTitle: chapter.title, partTitle: part?.title ?? null, order }
    if (chapter.favorite) {
      favorites.push({ ...where, note: chapter.favorite.note ?? '', createdAt: chapter.favorite.createdAt ?? null })
    }
    ;(chapter.marks ?? []).forEach((m, markIndex) => {
      marks.push({
        ...where, markIndex, uid: m.uid ?? undefined, quote: m.quote ?? '', note: m.note ?? '',
        createdAt: m.createdAt ?? null, updatedAt: m.updatedAt ?? null,
      })
    })
    ;(chapter.bookmarks ?? []).forEach((b) => {
      bookmarks.push({ ...where, scrollRatio: b.scrollRatio ?? 0, note: b.note ?? '', createdAt: b.createdAt ?? null })
    })
  })
  return { favorites, marks, bookmarks, chapterKeys, readableKeys }
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** Mark notes are rich-text HTML; this is their text for previews and search. */
export function plainText(html) {
  return (html ?? '')
    .replace(/<(br|\/p|\/div|\/li|\/h\d)[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#\d+|#x[\da-f]+|\w+);/gi, (all, e) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
        return Number.isFinite(code) ? String.fromCodePoint(code) : all
      }
      return ENTITIES[e.toLowerCase()] ?? all
    })
    .replace(/\s+/g, ' ')
    .trim()
}

/** The record with its notes, computing and saving them for records imported before notes existed. */
export async function ensureNotes(record, { index, readBook }) {
  if (record.notesVersion === NOTES_VERSION && record.notes) return record
  const notes = extractNotes(await readBook(record))
  const updated = {
    ...record, notes, notesVersion: NOTES_VERSION,
    favoriteCount: notes.favorites.length, markCount: notes.marks.length,
  }
  await index.putBook(updated)
  return updated
}

/**
 * Every note of the library as flat items: { type: 'favorite' | 'mark' | 'bookmark', book, ... }.
 * Bookmarks are the desktop's (`source: 'desktop'`) and the phone's own (`source: 'phone'`,
 * with `id`); phone bookmarks of books no longer on the phone are left out. Marks show the
 * phone's pending `markEdits` (markEdits.js applyMarkEdits); a mark created on the phone is
 * placed after its chapter's other marks.
 */
export function collectNotes(records, phoneBookmarks = [], markEdits = []) {
  const items = []
  const byKey = new Map(records.map((r) => [r.bookKey, r]))
  const editsByBook = new Map()
  for (const e of markEdits) {
    if (!editsByBook.has(e.bookKey)) editsByBook.set(e.bookKey, [])
    editsByBook.get(e.bookKey).push(e)
  }
  for (const book of records) {
    const notes = book.notes ?? { favorites: [], marks: [], bookmarks: [] }
    notes.favorites.forEach((f) => items.push({ type: 'favorite', book, ...f }))
    applyMarkEdits(notes.marks, editsByBook.get(book.bookKey)).forEach((m) => {
      const fromPhone = m.markIndex === undefined
      const order = fromPhone ? (book.notes?.chapterKeys?.indexOf(m.chapterKey) ?? -1) : m.order
      items.push({
        type: 'mark', book, ...m,
        ...(fromPhone && { order: order < 0 ? Number.MAX_SAFE_INTEGER : order, markIndex: Number.MAX_SAFE_INTEGER }),
      })
    })
    notes.bookmarks.forEach((b) => items.push({ type: 'bookmark', source: 'desktop', book, ...b }))
  }
  for (const b of phoneBookmarks) {
    const book = byKey.get(b.bookKey)
    if (!book) continue
    const order = book.notes?.chapterKeys?.indexOf(b.chapterKey) ?? -1
    items.push({
      type: 'bookmark', source: 'phone', book, id: b.id, chapterKey: b.chapterKey, chapterTitle: b.chapterTitle,
      order: order < 0 ? Number.MAX_SAFE_INTEGER : order, scrollRatio: b.scrollRatio, note: b.note ?? '',
      excerpt: b.excerpt ?? '', createdAt: b.createdAt,
    })
  }
  return items
}

/** Items matching the search text (quote, note, chapter, book) and, if given, one book. */
export function filterNotes(items, { query = '', bookKey = '' } = {}) {
  const q = query.trim().toLowerCase()
  return items.filter((it) => {
    if (bookKey && it.book.bookKey !== bookKey) return false
    if (!q) return true
    const text = [it.quote, plainText(it.note), it.excerpt, it.chapterTitle, it.partTitle, it.book.title, it.book.author]
      .filter(Boolean).join('\n').toLowerCase()
    return text.includes(q)
  })
}

const time = (it) => it.updatedAt ?? it.createdAt ?? ''

/**
 * Sorted items: 'book' groups by book title, then reading order (and position in the chapter);
 * 'recent' puts the newest first.
 */
export function sortNotes(items, mode = 'book') {
  const sorted = [...items]
  if (mode === 'recent') return sorted.sort((a, b) => time(b).localeCompare(time(a)))
  return sorted.sort((a, b) =>
    a.book.title.localeCompare(b.book.title, 'zh-CN')
    || a.book.bookKey.localeCompare(b.book.bookKey)
    || a.order - b.order
    || (a.markIndex ?? 0) - (b.markIndex ?? 0)
    || (a.scrollRatio ?? 0) - (b.scrollRatio ?? 0))
}

/** Consecutive items of the same group as [{ key, title, items }], keeping the order. */
export function groupNotes(items, keyOf, titleOf) {
  const groups = []
  for (const it of items) {
    const key = keyOf(it)
    if (groups.at(-1)?.key !== key) groups.push({ key, title: titleOf(it), items: [] })
    groups.at(-1).items.push(it)
  }
  return groups
}

/** How the reader's ?mark= names a mark: its uid, or its position in the chapter without one. */
export const markRef = (mark) => mark.uid ?? mark.markIndex

// Same test as the shared normalizeReviewContent: stored HTML (older notes) versus Markdown.
const HTML_NOTE = /<\/?(p|h[1-6]|ul|ol|li|strong|em|u|s|blockquote|br|span|a|div|hr|pre|code)\b/i

/**
 * Whether editing the note in a plain text box loses formatting: true for HTML notes. Notes
 * are Markdown since V14, and editing Markdown's own text keeps it (two-way-marks-sync.md §9.1).
 */
export const isHtmlNote = (note) => HTML_NOTE.test(note ?? '')

/** The note as text to edit: Markdown as it is; HTML as plain text, paragraphs on blank lines. */
export function editableNoteText(note) {
  if (!isHtmlNote(note)) return note ?? ''
  const text = note
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d|blockquote|pre)>/gi, '\n\n')
    .replace(/<[^>]*>/g, '')
  return plainText(text.replace(/\n/g, '\uE000')).replace(/ ?\uE000 ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** The text copied for a mark: the quote, its note, and where it is from. */
export function markCopyText(mark, bookTitle) {
  const note = plainText(mark.note)
  const source = `——《${bookTitle}》${mark.chapterTitle ? ` ${mark.chapterTitle}` : ''}`
  return [mark.quote, note && `笔记：${note}`, source].filter(Boolean).join('\n\n')
}
