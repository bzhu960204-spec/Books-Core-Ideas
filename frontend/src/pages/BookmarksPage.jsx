import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { bookmarkApi } from '../api';
import { useBookmarks, useBooks, useRefresh } from '../queries';
import BookPicker from '../components/BookPicker';
import BookmarkList from '../components/bookmarks/BookmarkList';
import { reportError } from '../components/feedback/toast';

const NONE = [];

// Group bookmarks under a human "Today / Yesterday / date" heading.
function dayLabel(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  const today = new Date();
  const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((start(today) - start(d)) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

const matches = (b, q) =>
  [b.note, b.excerpt, b.chapterTitle, b.bookTitle, b.bookAuthor].some(t => (t || '').toLowerCase().includes(q));

// Every bookmark across the library (a spot in a chapter's explanation with its first
// words and an optional note), newest first, by day. Filter by book, search the notes
// and text, write or change a note in place, or open the bookmark at its spot.
export default function BookmarksPage() {
  const navigate = useNavigate();
  const bookmarksQuery = useBookmarks();
  const bookmarks = bookmarksQuery.data ?? NONE;
  const loading = bookmarksQuery.isPending;
  const error = bookmarksQuery.error ? (bookmarksQuery.error.message || 'Failed to load the bookmarks') : null;
  const books = useBooks().data ?? NONE;
  const refresh = useRefresh();
  const [filterBookId, setFilterBookId] = useState('');
  const [search, setSearch] = useState('');

  const openBookmark = (b) => {
    navigate(`/book/${b.bookId}`, {
      state: { openExplanation: { chapterId: b.chapterId, bookmark: { excerpt: b.excerpt, scrollRatio: b.scrollRatio } } },
    });
  };

  // Rethrown so the note editor / delete confirmation stays open after a failure.
  const updateNote = async (id, note) => {
    try {
      await bookmarkApi.updateNote(id, note);
    } catch (err) {
      reportError('Could not save the note', err);
      throw err;
    }
    await refresh();
  };

  const remove = async (bookmark) => {
    try {
      await bookmarkApi.delete(bookmark.id);
    } catch (err) {
      reportError('Could not delete the bookmark', err);
      throw err;
    }
    await refresh();
  };

  const q = search.trim().toLowerCase();
  const filtered = bookmarks
    .filter(b => !filterBookId || String(b.bookId) === String(filterBookId))
    .filter(b => !q || matches(b, q));

  // Preserve the already-sorted (newest-first) order while grouping by day.
  const groups = [];
  const indexByLabel = {};
  for (const b of filtered) {
    const label = dayLabel(b.createdAt);
    if (indexByLabel[label] === undefined) {
      indexByLabel[label] = groups.length;
      groups.push({ label, items: [] });
    }
    groups[indexByLabel[label]].items.push(b);
  }

  return (
    <div className="bank-page">
      <div className="bank-header">
        <h1>🔖 Bookmarks</h1>
        <p className="bank-subtitle">Spots you kept in the explanations, with your notes</p>
      </div>

      <div className="bank-toolbar">
        <input
          className="library-search"
          type="search"
          placeholder="Search notes and text…"
          aria-label="Search bookmarks"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <BookPicker books={books} selectedId={filterBookId} onSelect={setFilterBookId} />
        <span className="bank-count">{filtered.length} bookmark{filtered.length !== 1 ? 's' : ''}</span>
      </div>

      {error && <div className="bank-error">{error}</div>}
      {loading && <div className="bank-loading">Loading bookmarks…</div>}

      {!loading && !error && filtered.length === 0 && (
        <div className="bank-empty">
          <p>
            {bookmarks.length === 0
              ? 'No bookmarks yet. In a chapter’s explanation, use “🔖 Add bookmark” to keep a spot with a note.'
              : 'No bookmarks match.'}
          </p>
        </div>
      )}

      {!loading && groups.map(group => (
        <div key={group.label} className="history-group">
          <h2 className="history-day">{group.label}</h2>
          <BookmarkList
            bookmarks={group.items}
            showBook
            showChapter
            onOpen={openBookmark}
            onUpdateNote={updateNote}
            onDelete={remove}
          />
        </div>
      ))}
    </div>
  );
}
