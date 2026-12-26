// Grouping of saved passages for the Saved Passages page: books by how recently
// a passage was saved from them, and a book's passages by chapter in reading order.

const DAY_MS = 24 * 60 * 60 * 1000;

// Reading order inside a book: part, chapter, then position in the explanation.
export const byReadingOrder = (a, b) =>
  (a.partOrderIndex ?? Number.MAX_SAFE_INTEGER) - (b.partOrderIndex ?? Number.MAX_SAFE_INTEGER)
  || (a.chapterOrderIndex ?? 0) - (b.chapterOrderIndex ?? 0)
  || (a.chapterId ?? 0) - (b.chapterId ?? 0)
  || (a.startOffset ?? 0) - (b.startOffset ?? 0)
  || a.id - b.id;

export const byNewest = (a, b) => (b.createdAt || '').localeCompare(a.createdAt || '') || b.id - a.id;

export function chapterLabel(mark) {
  const title = mark.chapterTitle || 'Chapter';
  return mark.chapterOrderIndex != null ? `${mark.chapterOrderIndex}. ${title}` : title;
}

/**
 * One entry per book with its passages in reading order, the most recently saved
 * passage first: { bookId, title, author, items, lastSavedAt }.
 */
export function bookSummaries(marks) {
  const books = new Map();
  for (const m of marks) {
    let book = books.get(m.bookId);
    if (!book) {
      book = { bookId: m.bookId, title: m.bookTitle, author: m.bookAuthor, items: [], lastSavedAt: '' };
      books.set(m.bookId, book);
    }
    book.items.push(m);
    if ((m.createdAt || '') > book.lastSavedAt) book.lastSavedAt = m.createdAt || '';
  }
  const list = [...books.values()];
  for (const book of list) book.items.sort(byReadingOrder);
  return list.sort((a, b) => b.lastSavedAt.localeCompare(a.lastSavedAt) || a.title.localeCompare(b.title));
}

/** "Last 7 days", "This month", or the month ("November 2026") a date falls in. */
export function recencyBucket(iso, now = new Date()) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return { key: 'unknown', label: 'Earlier' };
  if (now - d < 7 * DAY_MS) return { key: 'week', label: 'Last 7 days' };
  if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) {
    return { key: 'month', label: 'This month' };
  }
  return {
    key: `${d.getFullYear()}-${d.getMonth()}`,
    label: d.toLocaleDateString(undefined, { year: 'numeric', month: 'long' }),
  };
}

/** Consecutive books (already newest first) under their recency heading. */
export function bucketBooks(books, now = new Date()) {
  const buckets = [];
  for (const book of books) {
    const bucket = recencyBucket(book.lastSavedAt, now);
    const last = buckets[buckets.length - 1];
    if (last && last.key === bucket.key) last.books.push(book);
    else buckets.push({ ...bucket, books: [book] });
  }
  return buckets;
}

/** A book's passages (in reading order) split into chapters: { chapterId, title, items }. */
export function chapterGroups(items) {
  const chapters = [];
  for (const m of items) {
    const last = chapters[chapters.length - 1];
    if (last && last.chapterId === m.chapterId) last.items.push(m);
    else chapters.push({ chapterId: m.chapterId, title: chapterLabel(m), items: [m] });
  }
  return chapters;
}
