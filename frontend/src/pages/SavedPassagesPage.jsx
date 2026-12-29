import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { markApi } from '../api';
import { useDebouncedValue, useMarks, useRefresh } from '../queries';
import ConfirmDialog from '../components/ConfirmDialog';
import { attempt } from '../components/feedback/toast';
import MarkItem from '../components/marks/MarkItem';
import PassageFocusDialog from '../components/marks/PassageFocusDialog';
import RecentlyDeletedDialog from '../components/marks/RecentlyDeletedDialog';
import { fetchExplanationContent } from '../components/marks/usePassageExcerpt';
import { useStoredFlag } from '../components/marks/useSavedPassagesMaximized';
import {
  bookSummaries, bucketBooks, byNewest, chapterGroups, chapterLabel,
} from '../components/marks/passageGroups';

const NONE = [];
const NO_PICKS = new Set();
const RECENT = 'recent';
const RECENT_LIMIT = 30;
const PREVIEW_CHARS = 300;

const FILTERS = [
  { value: 'all', label: 'All', test: () => true },
  { value: 'noted', label: 'With notes', test: m => !!m.note },
  { value: 'orphaned', label: '⚠ Orphaned', test: m => !!m.orphaned },
];

function shortDate(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, sameYear
    ? { month: 'short', day: 'numeric' }
    : { year: 'numeric', month: 'short', day: 'numeric' });
}

function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const plural = (n, word) => `${n} ${word}${n !== 1 ? 's' : ''}`;
const oneLine = (text) => (text || '').replace(/\s+/g, ' ').trim();
const preview = (text) => {
  const flat = oneLine(text);
  return flat.length > PREVIEW_CHARS ? `${flat.slice(0, PREVIEW_CHARS)}…` : flat;
};

// Every passage saved from chapter explanations, across all books. Left: one
// row per book, the book saved from most recently first, so whole books can be
// skipped at a glance; right: the chosen book's passages by chapter (or the
// newest passages of every book), as a compact list to pick from or as full
// cards. The chosen book is kept in the URL (?book=), so Back after "Jump to"
// returns to it.
export default function SavedPassagesPage() {
  const navigate = useNavigate();
  const refresh = useRefresh();
  const [searchParams, setSearchParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [order, setOrder] = useState('reading'); // in a book: 'reading' | 'recent'
  const [cards, setCards] = useStoredFlag('savedPassagesCards'); // remembered; list view by default
  const [picked, setPicked] = useState({ scope: null, ids: NO_PICKS });
  const [focus, setFocus] = useState(null); // { ids, id, random } | null
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [trashOpen, setTrashOpen] = useState(false);

  const params = useDebouncedValue({ q }, 300);
  const marksQuery = useMarks(params);
  const marks = marksQuery.data ?? NONE;
  const loading = marksQuery.isPending;
  const error = marksQuery.error ? (marksQuery.error.message || 'Failed to load saved passages') : null;
  const narrowed = !!q || filter !== 'all';

  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map(f => [f.value, marks.filter(f.test).length])),
    [marks],
  );
  const visible = useMemo(() => {
    const test = FILTERS.find(f => f.value === filter)?.test ?? (() => true);
    return marks.filter(test);
  }, [marks, filter]);
  const books = useMemo(() => bookSummaries(visible), [visible]);
  const buckets = useMemo(() => bucketBooks(books), [books]);

  // A book that no longer has a listed passage (search, filter, deletions) shows the recent list.
  const requested = searchParams.get('book') ?? RECENT;
  const book = books.find(b => String(b.bookId) === requested) ?? null;
  const selection = book ? String(book.bookId) : RECENT;

  const recentItems = useMemo(
    () => (narrowed ? visible : visible.slice(0, RECENT_LIMIT)),
    [narrowed, visible],
  );
  const shownItems = useMemo(() => {
    if (!book) return recentItems;
    return order === 'recent' ? [...book.items].sort(byNewest) : book.items;
  }, [book, order, recentItems]);

  // Picked passages belong to the book (or recent list) they were picked in.
  const pickedIds = picked.scope === selection ? picked.ids : NO_PICKS;
  const pickedItems = useMemo(() => shownItems.filter(m => pickedIds.has(m.id)), [shownItems, pickedIds]);

  const byId = useMemo(() => new Map(marks.map(m => [m.id, m])), [marks]);
  const focusMarks = focus ? focus.ids.map(id => byId.get(id)).filter(Boolean) : NONE;
  const focusMark = focus ? byId.get(focus.id) : null;

  const select = (value) => {
    if (value !== selection) setPicked({ scope: null, ids: NO_PICKS });
    setSearchParams(value === RECENT ? {} : { book: value }, { replace: true });
  };

  const pick = (ids, on) => setPicked(prev => {
    const next = new Set(prev.scope === selection ? prev.ids : NO_PICKS);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    return { scope: selection, ids: next };
  });
  const clearPicks = () => setPicked({ scope: null, ids: NO_PICKS });

  const openFocus = (mark) => setFocus({ ids: shownItems.map(m => m.id), id: mark.id, random: false });
  const review = (list, random) => {
    const ids = (random ? shuffled(list) : list).map(m => m.id);
    if (ids.length > 0) setFocus({ ids, id: ids[0], random });
  };

  const jump = (mark) => {
    navigate(`/book/${mark.bookId}`, { state: { openExplanation: { chapterId: mark.chapterId, anchor: mark } } });
  };
  const relink = (mark) => {
    navigate(`/book/${mark.bookId}`, { state: { openExplanation: { chapterId: mark.chapterId, relinkMark: mark } } });
  };

  // Thrown errors are shown by the focus dialog.
  const saveNote = async (mark, note) => {
    await markApi.updateNote(mark.id, note);
    await refresh();
  };

  const confirmDelete = async () => {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (!target) return;
    // The focus dialog moves on to the next passage (else the previous one, else closes).
    let nextFocus;
    if (focus && focus.id === target.id) {
      const at = focusMarks.findIndex(m => m.id === target.id);
      nextFocus = focusMarks[at + 1] ?? focusMarks[at - 1] ?? null;
    }
    if (!await attempt('Could not delete the passage', () => markApi.delete(target.id))) return;
    if (nextFocus !== undefined) {
      setFocus(prev => (nextFocus ? { ...prev, ids: prev.ids.filter(id => id !== target.id), id: nextFocus.id } : null));
    }
    refresh();
  };

  const itemProps = { onFocus: openFocus, onJump: jump, onRelink: relink, onDelete: setDeleteTarget };
  const listProps = { pickedIds, onPick: pick, onOpen: openFocus };
  const paneTools = (
    <>
      <ViewToggle cards={cards} onChange={setCards} />
      <button
        type="button"
        className="marks-action passages-icon-btn"
        aria-label="Random review"
        title="Random review: go through these passages in random order"
        onClick={() => review(shownItems, true)}
      >🎲</button>
    </>
  );
  const selectionBar = pickedItems.length > 0 && (
    <SelectionBar
      count={pickedItems.length}
      onReview={() => review(pickedItems, false)}
      onShuffle={() => review(pickedItems, true)}
      onClear={clearPicks}
    />
  );

  return (
    <div className="bank-page passages-page">
      <div className="bank-header passages-header">
        <h1>📑 Saved Passages</h1>
        <p className="bank-subtitle">Passages and notes saved from chapter explanations, across all your books</p>
        <button
          type="button"
          className="btn btn-secondary btn-sm passages-trash-btn"
          title="Passages deleted on the phone, kept for 30 days"
          onClick={() => setTrashOpen(true)}
        >🗑 Recently deleted</button>
      </div>

      <div className="passages-toolbar">
        <input
          className="form-input passages-search"
          type="text"
          placeholder="Search passages, notes, chapters, books..."
          value={q}
          onChange={e => setQ(e.target.value)}
          aria-label="Search saved passages"
        />
        <div className="passages-filters" role="group" aria-label="Show">
          {FILTERS.map(f => (
            <button
              key={f.value}
              type="button"
              className={`passages-filter${filter === f.value ? ' is-active' : ''}`}
              aria-pressed={filter === f.value}
              onClick={() => setFilter(f.value)}
            >
              {f.label} <span className="passages-filter-count">{counts[f.value]}</span>
            </button>
          ))}
        </div>
      </div>

      {error && <div className="bank-error">{error}</div>}
      {loading && <div className="loading">Loading saved passages</div>}

      {!loading && !error && visible.length === 0 && (
        <div className="empty-state">
          <div className="empty-state-icon">📑</div>
          <p className="empty-state-text">{narrowed ? 'No saved passages match your filters' : 'No saved passages yet'}</p>
          <p className="empty-state-hint">
            {narrowed
              ? 'Try adjusting your search or clearing the filters.'
              : 'Open a chapter’s explanation and select some text to save it as a passage.'}
          </p>
        </div>
      )}

      {!loading && visible.length > 0 && (
        <div className="passages-layout">
          <nav className="passages-books" aria-label="Books">
            <button
              type="button"
              className={`passages-book-btn passages-recent-btn${selection === RECENT ? ' is-active' : ''}`}
              aria-current={selection === RECENT ? 'true' : undefined}
              onClick={() => select(RECENT)}
            >
              <span className="passages-book-name">{narrowed ? '🔍 All matches' : '🕘 Recently saved'}</span>
              <span className="passages-book-count">{recentItems.length}</span>
            </button>
            {buckets.map(bucket => (
              <div key={bucket.key} className="passages-bucket">
                <h2 className="passages-bucket-title">{bucket.label}</h2>
                {bucket.books.map(b => {
                  const active = selection === String(b.bookId);
                  return (
                    <button
                      key={b.bookId}
                      type="button"
                      className={`passages-book-btn${active ? ' is-active' : ''}`}
                      aria-current={active ? 'true' : undefined}
                      title={b.author ? `${b.title} — ${b.author}` : b.title}
                      onClick={() => select(String(b.bookId))}
                    >
                      <span className="passages-book-name">{b.title}</span>
                      <span className="passages-book-count">{b.items.length}</span>
                      <span className="passages-book-date">{shortDate(b.lastSavedAt)}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

          {book ? (
            <BookPane
              key={selection}
              book={book}
              items={shownItems}
              order={order}
              onOrderChange={setOrder}
              cards={cards}
              tools={paneTools}
              selectionBar={selectionBar}
              itemProps={itemProps}
              listProps={listProps}
            />
          ) : (
            <section className="passages-pane" aria-label="Recently saved">
              <header className="passages-pane-header">
                <div className="passages-pane-heading">
                  <h2 className="passages-pane-title">{narrowed ? 'All matches' : 'Recently saved'}</h2>
                  <span className="passages-pane-sub">
                    {narrowed
                      ? `${plural(recentItems.length, 'passage')} in ${plural(books.length, 'book')}`
                      : `The ${plural(recentItems.length, 'newest passage')} of every book`}
                  </span>
                  <span className="passages-actions-spacer" />
                  <div className="passages-pane-actions">{paneTools}</div>
                </div>
                {selectionBar}
              </header>
              <div className="passages-pane-body">
                {cards ? (
                  <div className="marks-panel">
                    {recentItems.map(m => (
                      <MarkItem key={m.id} mark={m} source={<SourceLine mark={m} withBook />} {...itemProps} />
                    ))}
                  </div>
                ) : (
                  <PassageRows items={recentItems} withSource {...listProps} />
                )}
              </div>
            </section>
          )}
        </div>
      )}

      {focus && focusMark && (
        <PassageFocusDialog
          marks={focusMarks}
          markId={focus.id}
          chapterTitle={`${focus.random ? '🎲 ' : ''}${focusMark.bookTitle} · ${chapterLabel(focusMark)}`}
          loadExplanation={fetchExplanationContent}
          onNavigate={id => setFocus(prev => ({ ...prev, id }))}
          onSaveNote={saveNote}
          onJump={jump}
          onRelink={relink}
          onDelete={setDeleteTarget}
          onClose={() => setFocus(null)}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          message="Delete this saved passage? This cannot be undone."
          onConfirm={confirmDelete}
          onClose={() => setDeleteTarget(null)}
        />
      )}

      {trashOpen && <RecentlyDeletedDialog onChanged={refresh} onClose={() => setTrashOpen(false)} />}
    </div>
  );
}

function ViewToggle({ cards, onChange }) {
  return (
    <div className="passages-view-toggle" role="group" aria-label="View">
      <button
        type="button"
        className={`marks-action passages-icon-btn${!cards ? ' is-active' : ''}`}
        aria-pressed={!cards}
        aria-label="List view"
        title="List: one line per passage, to pick what to read"
        onClick={() => onChange(false)}
      >☰</button>
      <button
        type="button"
        className={`marks-action passages-icon-btn${cards ? ' is-active' : ''}`}
        aria-pressed={cards}
        aria-label="Card view"
        title="Cards: every passage in full"
        onClick={() => onChange(true)}
      >▤</button>
    </div>
  );
}

function SelectionBar({ count, onReview, onShuffle, onClear }) {
  return (
    <div className="passages-selection" role="group" aria-label="Selected passages">
      <span className="passages-selection-count">{count} selected</span>
      <button type="button" className="btn btn-primary btn-sm" onClick={onReview}>▶ Review selected</button>
      <button type="button" className="btn btn-secondary btn-sm" onClick={onShuffle}>🎲 Shuffle</button>
      <button type="button" className="btn-link passages-selection-clear" onClick={onClear}>Clear</button>
    </div>
  );
}

function SourceLine({ mark, withBook = false }) {
  return (
    <>
      {withBook && (
        <>
          <span className="marks-source-book">{mark.bookTitle}</span>
          <span className="marks-source-sep"> · </span>
        </>
      )}
      <span className="marks-source-chapter">{chapterLabel(mark)}</span>
    </>
  );
}

// ↑ / ↓ from a row moves to the row above / below in the same pane.
function moveRowFocus(from, step) {
  const rows = [...(from.closest('.passages-pane-body')?.querySelectorAll('.passage-row-main') ?? [])];
  rows[rows.indexOf(from) + step]?.focus();
}

// The list view: one line per passage (its opening, which often reads as a
// title), with a checkbox to pick it for review. Click / Enter opens the passage,
// Space picks it, ↑ / ↓ move between rows.
function PassageRows({ items, numbers = null, withSource = false, pickedIds, onPick, onOpen }) {
  return (
    <ul className="passage-rows">
      {items.map((mark, i) => {
        const number = numbers?.get(mark.id) ?? i + 1;
        const on = pickedIds.has(mark.id);
        return (
          <li key={mark.id} className={`passage-row${on ? ' is-picked' : ''}`} data-mark-id={mark.id}>
            <input
              type="checkbox"
              className="passage-row-check"
              checked={on}
              onChange={e => onPick([mark.id], e.target.checked)}
              aria-label={`Select passage ${number}`}
            />
            <button
              type="button"
              className={`passage-row-main${mark.orphaned ? ' is-orphaned' : ''}`}
              title={preview(mark.quote)}
              onClick={() => onOpen(mark)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  moveRowFocus(e.currentTarget, e.key === 'ArrowDown' ? 1 : -1);
                } else if (e.key === ' ') {
                  e.preventDefault();
                  onPick([mark.id], !on);
                }
              }}
            >
              <span className="passage-row-number">{number}</span>
              <span className="passage-row-text">{oneLine(mark.quote)}</span>
              {withSource && (
                <span className="passage-row-source">{mark.bookTitle} · {chapterLabel(mark)}</span>
              )}
              {mark.note && <span className="passage-row-flag" title="Has a note" aria-label="Has a note">📝</span>}
              {mark.source === 'phone' && (
                <span className="passage-row-flag" title="Saved on the phone" aria-label="Saved on the phone">📱</span>
              )}
              {mark.orphaned && (
                <span className="passage-row-flag marks-stale" title="Orphaned" aria-label="Orphaned">⚠</span>
              )}
              <span className="passage-row-date">{shortDate(mark.createdAt)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// The chapter being read (follows the scrolling); opens the book's chapter list to jump to one.
function ChapterOutline({ chapters, currentId, onPick }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const current = chapters.find(c => c.chapterId === currentId) ?? chapters[0];

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  return (
    <div className="passages-outline" ref={rootRef}>
      <button
        type="button"
        className="passages-outline-btn"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Chapters (now: ${current.title})`}
        title="Chapters of this book"
        onClick={() => setOpen(prev => !prev)}
      >
        <span aria-hidden="true">≡</span>
        <span className="passages-outline-current">{current.title}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="passages-outline-menu" role="menu" aria-label="Chapters">
          {chapters.map(c => (
            <button
              key={c.chapterId}
              type="button"
              role="menuitem"
              className={`passages-outline-item${c.chapterId === current.chapterId ? ' is-current' : ''}`}
              onClick={() => { setOpen(false); onPick(c.chapterId); }}
            >
              <span className="passages-outline-name">{c.title}</span>
              <span className="passages-book-count">{c.items.length}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Picks / unpicks every passage of a chapter; shows a dash when only some are picked.
function ChapterCheck({ chapter, pickedIds, onPick }) {
  const n = chapter.items.filter(m => pickedIds.has(m.id)).length;
  const all = n === chapter.items.length;
  return (
    <input
      type="checkbox"
      className="passage-row-check"
      checked={all}
      ref={el => { if (el) el.indeterminate = n > 0 && !all; }}
      onChange={() => onPick(chapter.items.map(m => m.id), !all)}
      aria-label={`Select all of ${chapter.title}`}
    />
  );
}

// One book's passages: by chapter in reading order (chapters can be collapsed
// and jumped to), or newest first; as list rows or cards. Keyed by book, so
// collapsing starts over.
function BookPane({ book, items, order, onOrderChange, cards, tools, selectionBar, itemProps, listProps }) {
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [currentId, setCurrentId] = useState(null);
  const bodyRef = useRef(null);
  const spyFrame = useRef(0);
  const chapters = useMemo(() => chapterGroups(book.items), [book.items]);
  // Passages are numbered in reading order, whichever order they are shown in.
  const numbers = useMemo(() => new Map(book.items.map((m, i) => [m.id, i + 1])), [book.items]);

  useEffect(() => () => cancelAnimationFrame(spyFrame.current), []);

  // The current chapter is the last one whose heading has scrolled to the top.
  const onScroll = () => {
    if (order !== 'reading' || spyFrame.current) return;
    spyFrame.current = requestAnimationFrame(() => {
      spyFrame.current = 0;
      const body = bodyRef.current;
      if (!body) return;
      let id = null;
      for (const el of body.querySelectorAll('[data-chapter-id]')) {
        if (el.offsetTop > body.scrollTop + 8) break;
        id = el.dataset.chapterId;
      }
      const found = chapters.find(c => String(c.chapterId) === id);
      setCurrentId(found ? found.chapterId : null);
    });
  };

  const toggle = (chapterId) => setCollapsed(prev => {
    const next = new Set(prev);
    if (next.has(chapterId)) next.delete(chapterId);
    else next.add(chapterId);
    return next;
  });

  const jumpToChapter = (chapterId) => {
    setCollapsed(prev => {
      if (!prev.has(chapterId)) return prev;
      const next = new Set(prev);
      next.delete(chapterId);
      return next;
    });
    setCurrentId(chapterId);
    requestAnimationFrame(() => {
      const body = bodyRef.current;
      const el = body?.querySelector(`[data-chapter-id="${chapterId}"]`);
      if (body && el) body.scrollTop = el.offsetTop;
    });
  };

  const allCollapsed = chapters.length > 0 && chapters.every(c => collapsed.has(c.chapterId));
  const reading = order === 'reading';

  const passages = (list, withChapter) => (cards ? (
    <div className="marks-panel">
      {list.map(m => (
        <MarkItem key={m.id} mark={m} source={withChapter ? <SourceLine mark={m} /> : null} {...itemProps} />
      ))}
    </div>
  ) : (
    <PassageRows items={list} numbers={numbers} {...listProps} />
  ));

  return (
    <section className="passages-pane" aria-label={book.title}>
      <header className="passages-pane-header">
        <div className="passages-pane-heading">
          <h2 className="passages-pane-title" title={book.title}>{book.title}</h2>
          <span className="passages-pane-sub">
            {book.author ? `${book.author} · ` : ''}
            {plural(book.items.length, 'passage')} · {plural(chapters.length, 'chapter')}
            {' · last saved '}{shortDate(book.lastSavedAt)}
          </span>
        </div>
        <div className="passages-pane-actions">
          {reading && chapters.length > 1 && (
            <ChapterOutline chapters={chapters} currentId={currentId} onPick={jumpToChapter} />
          )}
          <span className="passages-actions-spacer" />
          <div className="passages-order" role="group" aria-label="Order">
            {[['reading', 'Reading order'], ['recent', 'Newest first']].map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`passages-filter${order === value ? ' is-active' : ''}`}
                aria-pressed={order === value}
                onClick={() => onOrderChange(value)}
              >{label}</button>
            ))}
          </div>
          {reading && chapters.length > 1 && (
            <button
              type="button"
              className="marks-action passages-icon-btn"
              aria-label={allCollapsed ? 'Expand all' : 'Collapse all'}
              title={allCollapsed ? 'Expand all chapters' : 'Collapse all chapters (to see the outline)'}
              onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(chapters.map(c => c.chapterId)))}
            >{allCollapsed ? '⊞' : '⊟'}</button>
          )}
          {tools}
        </div>
        {selectionBar}
      </header>

      <div className={`passages-pane-body${cards ? '' : ' is-list'}`} ref={bodyRef} onScroll={onScroll}>
        {reading ? chapters.map(chapter => {
          const open = !collapsed.has(chapter.chapterId);
          return (
            <div key={chapter.chapterId} className="passages-chapter" data-chapter-id={chapter.chapterId}>
              <h3 className="passages-chapter-title">
                {!cards && <ChapterCheck chapter={chapter} {...listProps} />}
                <button
                  type="button"
                  className="passages-chapter-toggle"
                  aria-expanded={open}
                  onClick={() => toggle(chapter.chapterId)}
                >
                  <span className="passages-chapter-caret" aria-hidden="true">{open ? '▾' : '▸'}</span>
                  <span className="passages-chapter-name">{chapter.title}</span>
                  <span className="passages-book-count">{chapter.items.length}</span>
                </button>
              </h3>
              {open && passages(chapter.items, false)}
            </div>
          );
        }) : passages(items, true)}
      </div>
    </section>
  );
}
