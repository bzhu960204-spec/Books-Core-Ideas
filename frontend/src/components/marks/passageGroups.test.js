import { describe, expect, it } from 'vitest';
import { bookSummaries, bucketBooks, chapterGroups, recencyBucket } from './passageGroups';

const NOW = new Date(2026, 11, 26, 12, 0, 0);
const at = (y, m, d) => new Date(y, m, d, 9, 0, 0).toISOString();

describe('recencyBucket', () => {
  it('groups the last 7 days, the rest of this month, then by month', () => {
    expect(recencyBucket(at(2026, 11, 20), NOW).label).toBe('Last 7 days');
    expect(recencyBucket(at(2026, 11, 2), NOW).label).toBe('This month');
    expect(recencyBucket(at(2026, 10, 30), NOW).key).toBe('2026-10');
    expect(recencyBucket(at(2025, 11, 30), NOW).key).toBe('2025-11');
    expect(recencyBucket('', NOW).key).toBe('unknown');
  });
});

describe('bookSummaries / bucketBooks', () => {
  it('orders books by their newest passage and keeps each book’s passages in reading order', () => {
    const mark = (id, bookId, chapterOrderIndex, startOffset, createdAt, partOrderIndex = null) => ({
      id, bookId, bookTitle: `B${bookId}`, chapterId: bookId * 10 + chapterOrderIndex, chapterOrderIndex,
      partOrderIndex, startOffset, createdAt,
    });
    const books = bookSummaries([
      mark(1, 1, 2, 0, at(2026, 11, 25)),
      mark(2, 1, 1, 5, at(2026, 9, 1)),
      mark(3, 2, 1, 0, at(2026, 11, 26)),
      mark(4, 3, 1, 0, at(2026, 8, 1)),
      mark(5, 1, 1, 1, at(2026, 9, 2)),
    ]);

    expect(books.map(b => b.bookId)).toEqual([2, 1, 3]);
    expect(books[1].items.map(m => m.id)).toEqual([5, 2, 1]);
    expect(chapterGroups(books[1].items).map(c => c.items.map(m => m.id))).toEqual([[5, 2], [1]]);
    expect(bucketBooks(books, NOW).map(b => [b.label, b.books.map(x => x.bookId)]))
      .toEqual([['Last 7 days', [2, 1]], [expect.any(String), [3]]]);
  });

  it('puts chapters of earlier parts first', () => {
    const items = bookSummaries([
      { id: 1, bookId: 1, bookTitle: 'B', chapterId: 11, chapterOrderIndex: 1, partOrderIndex: 2, createdAt: 'x' },
      { id: 2, bookId: 1, bookTitle: 'B', chapterId: 12, chapterOrderIndex: 3, partOrderIndex: 1, createdAt: 'x' },
    ])[0].items;
    expect(items.map(m => m.id)).toEqual([2, 1]);
  });
});
