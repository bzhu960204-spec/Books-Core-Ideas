import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { bookmarkApi, explanationApi, markApi, progressApi } from '../../api';
import { queryKeys } from '../../queries';
import { attempt, reportError } from '../../components/feedback/toast';
import { planStaleRelocation } from '../../utils/markReanchor';
import { normalizeReviewContent } from '../../utils/reviewContent';

// State of the explanation reader for a loaded explanation (null = none yet).
// `relinkMark` is an orphaned passage the reader is picking new text for;
// `initialBookmark` a bookmark to open at.
function readerState(chapterId, data, startInEdit = false, initialScrollRatio = null, initialAnchor = null,
  relinkMark = null, initialBookmark = null) {
  return {
    chapterId, data: data || { content: '' }, startInEdit: startInEdit || !data, initialScrollRatio, initialAnchor,
    relinkMark, initialBookmark,
  };
}

const byPosition = (a, b) =>
  (a.chapterOrderIndex ?? 0) - (b.chapterOrderIndex ?? 0)
  || (a.startOffset ?? 0) - (b.startOffset ?? 0)
  || a.id - b.id;

/**
 * The chapter explanation (详解) reader of the book page: opening a chapter's
 * explanation (also from other pages via `deepLink`), saving and deleting
 * it, reading progress, bookmarks and saved passages. The explanation text is not
 * cached: it is fetched on open and kept here, so a background refetch can't move
 * the reader back to the top. `marks` are the book's saved passages, `progress` its
 * reading progress per chapter (most recent first).
 */
export function useExplanationReader({
  updateDetail, updateChapter, refresh, deepLink, bookLoaded, marks = [], progress = [],
}) {
  const queryClient = useQueryClient();
  const [modal, setModal] = useState(null); // { chapterId, data, startInEdit, initialScrollRatio, initialAnchor, relinkMark, initialBookmark }
  const [saving, setSaving] = useState(false);
  const openedFromState = useRef(false);

  // GET answers 204 (null) for "no explanation yet": then the reader opens as an
  // empty editor. A failed read is reported instead (BUG-18): an empty editor
  // there would look like a missing explanation, and saving it would replace it.
  // Without a position, passage or bookmark to go to, the chapter opens where it was last read.
  const open = async (chapterId, startInEdit = false, initialScrollRatio = null, initialAnchor = null,
    relinkMark = null, initialBookmark = null) => {
    const at = initialScrollRatio ?? (initialAnchor || relinkMark || initialBookmark
      ? null
      : (progress.find(p => p.chapterId === chapterId)?.scrollRatio ?? null));
    let data;
    try {
      data = await explanationApi.get(chapterId);
    } catch (err) {
      reportError('Could not open the explanation', err);
      return;
    }
    setModal(readerState(chapterId, data, startInEdit, at, initialAnchor, relinkMark, initialBookmark));
  };

  // Deep-link from Bookmarks (at a `bookmark`), Favorites / "Continue reading" (at a
  // scroll position) or Saved Passages (at a passage `anchor`, or picking new text for `relinkMark`).
  useEffect(() => {
    if (openedFromState.current || !bookLoaded || !deepLink?.chapterId) return;
    openedFromState.current = true;
    const anchor = deepLink.anchor ?? null;
    const relink = deepLink.relinkMark ?? null;
    const bookmark = deepLink.bookmark ?? null;
    const scrollRatio = anchor || relink || bookmark ? null : (deepLink.scrollRatio ?? 0);
    explanationApi.get(deepLink.chapterId).then(
      data => setModal(readerState(deepLink.chapterId, data, false, scrollRatio, anchor, relink, bookmark)),
      err => reportError('Could not open the explanation', err),
    );
  }, [bookLoaded, deepLink]);

  // Save and bookmark failures are reported here and rethrown, so the reader
  // stays in edit mode / doesn't show "✓ Saved". `anchorUpdates` (see
  // planReanchor) bring the chapter's saved passages in line with the new text; they
  // are applied after the text is saved, and a failure there is only reported.
  const save = async ({ content, anchorUpdates = [] }) => {
    if (!modal) return;
    const chapterId = modal.chapterId;
    setSaving(true);
    try {
      const saved = await explanationApi.save(chapterId, { content });
      updateChapter(chapterId, c => ({ ...c, hasExplanation: true }));
      // Clear startInEdit so the reader switches to view mode after the first save.
      setModal(m => (m ? { ...m, data: saved, startInEdit: false } : m));
      if (anchorUpdates.length) await syncAnchors(chapterId, anchorUpdates, 'Saved, but could not update the saved passages');
      refresh();
    } catch (err) {
      reportError('Could not save the explanation', err);
      throw err;
    } finally {
      setSaving(false);
    }
  };

  // Replaces the chapter's passages in the page data with the server's answer.
  const applyChapterMarks = (chapterId, chapterMarks) =>
    updateDetail(d => ({
      ...d,
      marks: [...d.marks.filter(m => m.chapterId !== chapterId), ...chapterMarks].sort(byPosition),
    }));

  const syncAnchors = async (chapterId, updates, failureMessage) => {
    try {
      applyChapterMarks(chapterId, await markApi.updateAnchors(chapterId, updates));
      return true;
    } catch (err) {
      reportError(failureMessage, err);
      return false;
    }
  };

  const remove = async () => {
    if (!modal) return;
    const chapterId = modal.chapterId;
    if (!await attempt('Could not delete the explanation', () => explanationApi.delete(chapterId))) return;
    updateDetail(d => ({ ...d, marks: d.marks.filter(m => m.chapterId !== chapterId) }));
    updateChapter(chapterId, c => ({ ...c, hasExplanation: false }));
    setModal(null);
    refresh();
  };

  // Bookmark a spot of the open explanation ({ scrollRatio, excerpt, note }). Failures are
  // reported here and rethrown, so the form stays open. Bookmarks don't move "continue
  // reading": that is the automatic reading progress.
  const addBookmark = async (spot) => {
    if (!modal) return;
    try {
      const saved = await bookmarkApi.create(modal.chapterId, spot);
      updateDetail(d => ({ ...d, bookmarks: [saved, ...d.bookmarks] }));
      refresh();
    } catch (err) {
      reportError('Could not save the bookmark', err);
      throw err;
    }
  };

  const updateBookmarkNote = async (bookmarkId, note) => {
    try {
      const updated = await bookmarkApi.updateNote(bookmarkId, note);
      updateDetail(d => ({ ...d, bookmarks: d.bookmarks.map(b => (b.id === bookmarkId ? updated : b)) }));
      refresh();
    } catch (err) {
      reportError('Could not save the note', err);
      throw err;
    }
  };

  const deleteBookmark = async (bookmark) => {
    try {
      await bookmarkApi.delete(bookmark.id);
      updateDetail(d => ({ ...d, bookmarks: d.bookmarks.filter(b => b.id !== bookmark.id) }));
      refresh();
    } catch (err) {
      reportError('Could not delete the bookmark', err);
      throw err;
    }
  };

  // Saves where the reader is (useAutoProgress decides when). The chapter becomes the
  // book's most recent read at once. Best effort: this runs in the background while
  // reading, so a failure is not shown (the next save tries again).
  const saveProgress = (chapterId, scrollRatio, options) =>
    progressApi.save(chapterId, scrollRatio, options)
      .then((saved) => {
        updateDetail(d => ({
          ...d,
          progress: [saved, ...(d.progress ?? []).filter(p => p.chapterId !== chapterId)],
        }));
        queryClient.invalidateQueries({ queryKey: queryKeys.recentReads });
      })
      .catch(() => {});

  // Save a passage selected in the open explanation.
  const saveMark = async (mark) => {
    if (!modal) return null;
    const saved = await markApi.create(modal.chapterId, mark);
    updateDetail(d => ({ ...d, marks: [...d.marks, saved].sort(byPosition) }));
    refresh();
    return saved;
  };

  const updateMarkNote = async (markId, note) => {
    const updated = await markApi.updateNote(markId, note);
    updateDetail(d => ({ ...d, marks: d.marks.map(m => (m.id === markId ? updated : m)) }));
    refresh();
  };

  const deleteMark = async (markId) => {
    await markApi.delete(markId);
    updateDetail(d => ({ ...d, marks: d.marks.filter(m => m.id !== markId) }));
    refresh();
  };

  // A jump that finds (or misses) the passage corrects its orphaned state, e.g.
  // for passages saved before orphans were tracked. Best effort: nothing is shown.
  const onAnchorResult = ({ id: markId, exact }) => {
    const mark = marks.find(m => m.id === markId);
    if (!mark || mark.orphaned === !exact) return;
    markApi.updateAnchors(mark.chapterId, [{ id: markId, orphaned: !exact }])
      .then(list => { applyChapterMarks(mark.chapterId, list); refresh(); })
      .catch(() => {});
  };

  // Passages saved on the phone against another version of the explanation (anchorStale,
  // two-way-marks-sync.md §7.4) are located in the text just opened and stored: found ones
  // get a fresh anchor, the rest are orphaned. Once per passage; best effort, nothing is shown.
  const relocated = useRef(new Set());
  useEffect(() => {
    if (!modal?.data?.content) return;
    const chapterId = modal.chapterId;
    const stale = marks.filter(m => m.chapterId === chapterId && m.anchorStale && !relocated.current.has(m.id));
    if (!stale.length) return;
    stale.forEach(m => relocated.current.add(m.id));
    const updates = planStaleRelocation(normalizeReviewContent(modal.data.content), stale);
    markApi.updateAnchors(chapterId, updates)
      .then(list => { applyChapterMarks(chapterId, list); refresh(); })
      .catch(() => stale.forEach(m => relocated.current.delete(m.id)));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when a chapter's text or passages change
  }, [modal?.chapterId, modal?.data, marks]);

  // Points an orphaned passage at newly selected text, keeping its note.
  const relinkMark = async (markId, anchor) => {
    if (!modal) return;
    const chapterId = modal.chapterId;
    const ok = await syncAnchors(chapterId, [{ id: markId, ...anchor, orphaned: false }],
      'Could not re-link the passage');
    if (!ok) throw new Error('Could not re-link the passage');
    setModal(m => (m ? { ...m, relinkMark: null } : m));
    refresh();
  };

  return {
    modal,
    open,
    close: () => setModal(null),
    save,
    saving,
    remove,
    addBookmark,
    updateBookmarkNote,
    deleteBookmark,
    saveProgress,
    saveMark,
    updateMarkNote,
    deleteMark,
    onAnchorResult,
    relinkMark,
    cancelRelink: () => setModal(m => (m ? { ...m, relinkMark: null } : m)),
  };
}
