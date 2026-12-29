// Full-text search across the library (improvement-roadmap.md #9). Each book's chapter texts
// are extracted once from book.json and kept in IndexedDB (searchText), tagged with the book's
// importedAt so a re-imported book is re-indexed. Searching is a plain scan in memory.
import { normalizeReviewContent } from '@shared/utils/reviewContent.js'
import { matchOffsets } from '../textFind.js'
import { chaptersOf } from './archive.js'

export const SEARCH_VERSION = 1
const SNIPPET_CONTEXT = 40

/** The text of rendered HTML, as the reader's DOM has it (textContent); nothing is loaded. */
export function htmlText(html) {
  if (!html) return ''
  return new DOMParser().parseFromString(html, 'text/html').body.textContent ?? ''
}

/** The searchable chapters of a book: titles always, explanation text when there is one. */
export function chapterTexts(book) {
  return chaptersOf(book).map(({ chapter, part, key }, order) => ({
    chapterKey: key,
    title: chapter.title ?? '',
    partTitle: part?.title ?? null,
    order,
    text: htmlText(normalizeReviewContent(chapter.explanation?.content)),
  }))
}

/**
 * Index entries ({ bookKey, importedAt, chapters }) for these records, building the ones that
 * are missing or stale. `onProgress(done, total)` reports building.
 */
export async function loadSearchEntries(records, { store, readBook, onProgress }) {
  const entries = []
  const stale = []
  for (const record of records) {
    const entry = await store.get(record.bookKey)
    if (entry?.version === SEARCH_VERSION && entry.importedAt === record.importedAt) entries.push({ record, entry })
    else stale.push(record)
  }
  for (const [i, record] of stale.entries()) {
    onProgress?.(i, stale.length)
    try {
      const entry = {
        bookKey: record.bookKey, importedAt: record.importedAt, version: SEARCH_VERSION,
        chapters: chapterTexts(await readBook(record)),
      }
      await store.put(entry)
      entries.push({ record, entry })
    } catch {
      // An unreadable book is left out of the search rather than failing it.
    }
  }
  return entries
}

function snippet(text, start, length) {
  const from = Math.max(0, start - SNIPPET_CONTEXT)
  const to = Math.min(text.length, start + length + SNIPPET_CONTEXT)
  const squash = (s) => s.replace(/\s+/g, ' ')
  return {
    before: (from > 0 ? '…' : '') + squash(text.slice(from, start)).trimStart(),
    match: text.slice(start, start + length),
    after: squash(text.slice(start + length, to)).trimEnd() + (to < text.length ? '…' : ''),
  }
}

/**
 * Books with matching chapters, in library order:
 * [{ book, count, chapters: [{ chapterKey, title, partTitle, titleMatch, count, snippets: [{ n, before, match, after }] }] }].
 * `n` is the match's position in the chapter text, for the reader's ?find=&n=.
 */
export function searchLibrary(entries, query, { snippetsPerChapter = 3 } = {}) {
  const q = query.trim()
  if (!q) return []
  const results = []
  for (const { record, entry } of entries) {
    const chapters = []
    for (const c of entry.chapters) {
      const offsets = matchOffsets(c.text, q)
      const titleMatch = matchOffsets(c.title, q).length > 0
      if (!offsets.length && !titleMatch) continue
      chapters.push({
        chapterKey: c.chapterKey, title: c.title, partTitle: c.partTitle, titleMatch,
        count: offsets.length,
        snippets: offsets.slice(0, snippetsPerChapter).map((start, n) => ({ n, ...snippet(c.text, start, q.length) })),
      })
    }
    if (chapters.length) {
      results.push({ book: record, count: chapters.reduce((n, c) => n + Math.max(c.count, 1), 0), chapters })
    }
  }
  return results
}

/** Splits `text` into [{ text, hit }] parts around the matches of `query`, for highlighting. */
export function highlightParts(text, query) {
  const q = query.trim()
  const parts = []
  let last = 0
  for (const start of q ? matchOffsets(text, q) : []) {
    if (start > last) parts.push({ text: text.slice(last, start), hit: false })
    parts.push({ text: text.slice(start, start + q.length), hit: true })
    last = start + q.length
  }
  if (last < text.length) parts.push({ text: text.slice(last), hit: false })
  return parts
}
