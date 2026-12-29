import { useQueryClient } from '@tanstack/react-query';
import { queryKeys, useBookDetail } from '../../queries';

const NONE = [];

/**
 * Everything the book page shows, from one cached request (GET /books/{id}/detail),
 * plus helpers that change that cache at once for immediate feedback after a
 * write; refresh() then confirms it from the server.
 */
export function useBookDetailData(id) {
  const queryClient = useQueryClient();
  const detailQuery = useBookDetail(id);
  const detail = detailQuery.data;
  const book = detail?.book ?? null;
  const chapters = detail?.chapters ?? NONE;
  const bookmarks = detail?.bookmarks ?? NONE; // newest first
  const progress = detail?.progress ?? NONE; // most recently read first

  const updateDetail = (change) =>
    queryClient.setQueryData(queryKeys.bookDetail(id), d => (d ? change(d) : d));
  const updateChapter = (chapterId, change) =>
    updateDetail(d => ({ ...d, chapters: d.chapters.map(c => (c.id === chapterId ? change(c) : c)) }));

  // The newest bookmark of each chapter (the list is newest first).
  const bookmarkByChapter = {};
  for (const b of bookmarks) bookmarkByChapter[b.chapterId] ??= b;

  return {
    isPending: detailQuery.isPending,
    error: detailQuery.error,
    refetch: detailQuery.refetch,
    book,
    chapters,
    parts: book?.structureType === 'PARTS' ? detail.parts : NONE,
    marks: detail?.marks ?? NONE, // saved explanation passages for this book
    bookmarks,
    progress,
    progressByChapter: Object.fromEntries(progress.map(p => [p.chapterId, p])),
    bookmarkByChapter,
    chapterById: (chapterId) => chapters.find(c => c.id === chapterId),
    updateDetail,
    updateChapter,
  };
}
