import { useEffect, useMemo, useRef, useState } from 'react';
import Modal from './Modal';
import ConfirmDialog from './ConfirmDialog';
import MarkItem from './marks/MarkItem';
import PassageFocusDialog from './marks/PassageFocusDialog';
import { fetchExplanationContent } from './marks/usePassageExcerpt';
import { useSavedPassagesMaximized } from './marks/useSavedPassagesMaximized';
import { fallbackChapter, marksByChapter } from './marks/marksByChapter';

const sameOrder = (a, b) => a.length === b.length && a.every((id, i) => id === b[i]);

// Lists the passages saved from this book's explanations: chapters that have
// passages on the left (in book order), the selected chapter's passages on the
// right. Clicking a passage opens a focus dialog to read it with its context
// and write a note; jump / delete are available from both places. Passages
// whose text an edit removed ("orphaned") are listed apart, last, to re-link
// to new text or delete.
export default function ExplanationMarksPanel({
  marks,
  chapters = [],
  parts = [],
  isParts = false,
  initialChapterId = null,
  onChapterChange,
  onJump,
  onRelink,
  onUpdateNote,
  onDelete,
  onClose,
}) {
  const [maximized, setMaximized] = useSavedPassagesMaximized();
  const [focus, setFocus] = useState(null); // { id } | null
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteOrphans, setDeleteOrphans] = useState(false);
  const contentRef = useRef(null);
  const activeChapterRef = useRef(null);
  const lastFocusedRef = useRef(null);

  const groups = useMemo(
    () => marksByChapter(marks, chapters, parts, isParts),
    [marks, chapters, parts, isParts],
  );
  const order = useMemo(() => groups.map(g => g.chapterId), [groups]);

  // `view.order` is the chapter order of the previous render, so a chapter that
  // just lost its last passage can hand over to its neighbour.
  const [view, setView] = useState({ selectedId: initialChapterId, order: [] });
  const selectedId = fallbackChapter(view.order, order, view.selectedId);
  if (selectedId !== view.selectedId || !sameOrder(view.order, order)) {
    setView({ selectedId, order });
  }
  const current = groups.find(g => g.chapterId === selectedId) ?? null;
  const items = useMemo(() => {
    if (!current) return [];
    return [...current.items.filter(m => !m.orphaned), ...current.items.filter(m => m.orphaned)];
  }, [current]);
  const live = items.filter(m => !m.orphaned);
  const orphans = items.filter(m => m.orphaned);
  const focusOpen = focus != null && items.some(m => m.id === focus.id);

  useEffect(() => {
    if (selectedId != null) onChapterChange?.(selectedId);
    if (contentRef.current) contentRef.current.scrollTop = 0;
    activeChapterRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedId, onChapterChange]);

  // After the focus dialog closes, bring the last viewed passage into view and flash it.
  useEffect(() => {
    if (focusOpen) return;
    const id = lastFocusedRef.current;
    if (id == null) return;
    lastFocusedRef.current = null;
    const el = contentRef.current?.querySelector(`[data-mark-id="${id}"]`);
    if (!el) return;
    el.scrollIntoView?.({ block: 'nearest' });
    el.classList.remove('mark-flash-block');
    void el.offsetWidth; // restart the animation
    el.classList.add('mark-flash-block');
    setTimeout(() => el.classList.remove('mark-flash-block'), 2200);
  }, [focusOpen]);

  const selectChapter = (chapterId) => {
    if (chapterId === selectedId) return;
    setView(prev => ({ ...prev, selectedId: chapterId }));
    setFocus(null);
    setError('');
  };

  const openFocus = (mark, { editNote = false } = {}) => {
    lastFocusedRef.current = mark.id;
    setFocus({ id: mark.id, editNote });
    setError('');
  };

  const navigateFocus = (id) => {
    lastFocusedRef.current = id;
    setFocus(prev => ({ ...prev, id }));
  };

  const saveNote = (mark, note) => onUpdateNote(mark.id, note);

  const confirmDelete = async () => {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (!target) return;
    setError('');
    // Show the next passage of the chapter, else the previous one, else close.
    let nextFocus;
    if (focusOpen && focus.id === target.id) {
      const at = items.findIndex(m => m.id === target.id);
      nextFocus = items[at + 1] ?? items[at - 1] ?? null;
    }
    try {
      if (nextFocus !== undefined) {
        // Switch before the list updates so the dialog doesn't close and reopen.
        lastFocusedRef.current = nextFocus ? nextFocus.id : null;
        setFocus(nextFocus ? { id: nextFocus.id } : null);
      }
      await onDelete(target.id);
    } catch {
      if (nextFocus !== undefined) {
        lastFocusedRef.current = target.id;
        setFocus({ id: target.id });
      }
      setError('Could not delete the passage. Try again.');
    }
  };

  const confirmDeleteOrphans = async () => {
    const targets = orphans;
    setDeleteOrphans(false);
    setError('');
    try {
      for (const mark of targets) await onDelete(mark.id);
    } catch {
      setError('Could not delete all orphaned passages. Try again.');
    }
  };

  const maximizeButton = (
    <button
      type="button"
      className="modal-icon-btn marks-maximize-btn"
      onClick={() => setMaximized(prev => !prev)}
      aria-label={maximized ? 'Restore' : 'Maximize'}
      title={maximized ? 'Restore size' : 'Maximize'}
    >{maximized ? '⤡' : '⛶'}</button>
  );

  return (
    <>
    <Modal
      size="xl"
      className={`marks-modal${maximized ? ' is-maximized' : ''}`}
      title={`Saved Passages (${marks.length})`}
      onClose={onClose}
      closeOnEsc={!deleteTarget && !deleteOrphans && !focusOpen}
      headerActions={maximizeButton}
    >
      {marks.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">📑</div>
          <div className="empty-state-text">No saved passages yet.</div>
          <div className="empty-state-hint">Open a chapter explanation and select some text to save it here.</div>
        </div>
      ) : (
        <div className="marks-layout">
          <nav className="marks-sidebar" aria-label="Chapters">
            {groups.map(group => {
              const active = group.chapterId === selectedId;
              const title = group.title || 'Chapter';
              return (
                <button
                  key={group.chapterId}
                  type="button"
                  ref={active ? activeChapterRef : null}
                  className={`marks-chapter-btn${active ? ' is-active' : ''}`}
                  aria-current={active ? 'true' : undefined}
                  title={title}
                  onClick={() => selectChapter(group.chapterId)}
                >
                  <span className="marks-chapter-title">{title}</span>
                  {group.items.some(m => m.orphaned) && (
                    <span className="marks-stale" title="Has orphaned passages" aria-label="Has orphaned passages">⚠</span>
                  )}
                  <span className="marks-chapter-count">{group.items.length}</span>
                </button>
              );
            })}
          </nav>
          <div className="marks-content" ref={contentRef}>
            {current && (
              <div className="marks-content-inner">
                <div className="marks-content-header">
                  <h4 className="marks-content-title">{current.title || 'Chapter'}</h4>
                  <span className="marks-content-count">
                    {current.items.length} {current.items.length === 1 ? 'passage' : 'passages'}
                  </span>
                </div>
                {error && <div className="marks-error" role="alert">{error}</div>}
                <div className="marks-panel">
                  {live.map(mark => (
                    <MarkItem
                      key={mark.id}
                      mark={mark}
                      onFocus={openFocus}
                      onJump={onJump}
                      onRelink={onRelink}
                      onDelete={setDeleteTarget}
                    />
                  ))}
                </div>
                {orphans.length > 0 && (
                  <section className="marks-orphans" aria-label="Orphaned passages">
                    <div className="marks-orphans-header">
                      <h5 className="marks-orphans-title">⚠ Orphaned ({orphans.length})</h5>
                      <button className="btn btn-danger btn-sm" onClick={() => setDeleteOrphans(true)}>
                        Delete all
                      </button>
                    </div>
                    <p className="marks-orphans-hint">
                      The explanation was edited and their text is no longer in it. Re-link a passage to new text
                      (its note is kept), or delete it.
                    </p>
                    <div className="marks-panel">
                      {orphans.map(mark => (
                        <MarkItem
                          key={mark.id}
                          mark={mark}
                          onFocus={openFocus}
                          onJump={onJump}
                          onRelink={onRelink}
                          onDelete={setDeleteTarget}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>

    {focusOpen && (
      <PassageFocusDialog
        marks={items}
        markId={focus.id}
        startEditing={!!focus.editNote}
        chapterTitle={current.title}
        loadExplanation={fetchExplanationContent}
        onNavigate={navigateFocus}
        onSaveNote={saveNote}
        onJump={onJump}
        onRelink={onRelink}
        onDelete={setDeleteTarget}
        onClose={() => setFocus(null)}
      />
    )}

    {deleteOrphans && (
      <ConfirmDialog
        message={`Delete the ${orphans.length} orphaned ${orphans.length === 1 ? 'passage' : 'passages'} of this chapter? This cannot be undone.`}
        onConfirm={confirmDeleteOrphans}
        onClose={() => setDeleteOrphans(false)}
      />
    )}

    {deleteTarget && (
      <ConfirmDialog
        message="Delete this saved passage? This cannot be undone."
        onConfirm={confirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    )}
    </>
  );
}
