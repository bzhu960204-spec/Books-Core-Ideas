// Reading progress of a book (doc/reading-progress-and-bookmarks/design.md): how far the
// reader is through it, from the per-chapter progress the reader saves automatically.
// Same rule as the phone app (mobile/src/data/bookProgress.js).

/** A chapter read to here (or one that fits on the screen) counts as read. */
export const READ_THRESHOLD = 0.9;

export const isRead = (progress) => (progress?.scrollRatio ?? 0) >= READ_THRESHOLD;

export const percent = (scrollRatio) => Math.round((scrollRatio ?? 0) * 100);

/**
 * { read, total, started } for a book's chapters and its progress entries
 * ({ chapterId, scrollRatio }). Chapters without an explanation have nothing to
 * read, so they count only when no chapter has one.
 */
export function bookReadProgress(chapters, progress) {
  const explained = chapters.filter(c => c.hasExplanation);
  const counted = explained.length ? explained : chapters;
  const byChapter = new Map(progress.map(p => [p.chapterId, p]));
  let read = 0;
  let started = false;
  for (const chapter of counted) {
    const entry = byChapter.get(chapter.id);
    if (!entry) continue;
    started = true;
    if (isRead(entry)) read++;
  }
  return { read, total: counted.length, started };
}
