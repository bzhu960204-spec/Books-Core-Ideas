import { lazy, Suspense, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { bookApi, importApi } from '../api';
import { queryKeys, useBooks, useCategories, useRecentReads, useRefresh } from '../queries';
import { isRead, percent } from '../utils/readingProgress';
import { bookImport } from '../utils/jsonImport';
import BookForm from '../components/BookForm';
import ConfirmDialog from '../components/ConfirmDialog';
import JsonImportModal from '../components/JsonImportModal';
import ReadingStatusControl from '../components/ReadingStatusControl';
import AddToCollectionModal from '../components/collections/AddToCollectionModal';
import { attempt } from '../components/feedback/toast';
import LoadError from '../components/feedback/LoadError';

// Opened rarely; kept out of the first screen's bundle (FE-04).
const BookMigrationModal = lazy(() => import('../components/BookMigrationModal'));

const BOOK_JSON_HINT = `// Single book (simple):
{
  "title": "Thinking, Fast and Slow",
  "author": "Daniel Kahneman",
  "isbn": "978-0374533557",
  "description": "A tour of the mind..."
}

// Or with chapters nested
// (a book's "Export JSON" output imports as is):
{
  "title": "My Book",
  "author": "Author Name",
  "chapters": [
    {
      "title": "Chapter 1",
      "orderIndex": 1,
      "summary": "Overview..."
    }
  ]
}`;

const NONE = [];

// How many passages were saved from the book; opens Saved Passages filtered to it.
function MarksBadge({ book, onOpen }) {
  const count = book.markCount ?? 0;
  if (count === 0) return null;
  return (
    <button
      type="button"
      className="book-marks-badge"
      title={`${count} saved passage${count !== 1 ? 's' : ''} — view them`}
      onClick={e => { e.stopPropagation(); onOpen(book); }}
    >📑 {count}</button>
  );
}

const readLabel = (r) => (isRead(r) ? '✓ Chapter read' : `${percent(r.scrollRatio)}%`);

// The books read most recently, each opening its last-read chapter where it was left:
// the one to pick up (the latest unfinished chapter) up front, the others as links.
function ContinueReadingShelf({ reads, onOpen }) {
  const [brokenCover, setBrokenCover] = useState(null);
  if (!reads.length) return null;
  const main = reads.find(r => !isRead(r)) ?? reads[0];
  const coverBroken = brokenCover === main.bookCoverUrl;
  const others = reads.filter(r => r !== main);
  return (
    <section className="continue-shelf" aria-label="Continue reading">
      <div className="continue-shelf-main">
        <button
          type="button"
          className="continue-shelf-cover-btn"
          title={`Continue “${main.bookTitle}” at ${main.chapterTitle}`}
          tabIndex={-1}
          onClick={() => onOpen(main)}
        >
          {main.bookCoverUrl && !coverBroken
            ? <img className="continue-shelf-cover" src={main.bookCoverUrl} alt="" onError={() => setBrokenCover(main.bookCoverUrl)} />
            : <span className="continue-shelf-cover placeholder" aria-hidden="true">{main.bookTitle?.charAt(0)}</span>}
        </button>
        <div className="continue-shelf-text">
          <span className="continue-shelf-eyebrow">Pick up where you left off</span>
          <span className="continue-shelf-book" title={main.bookTitle}>{main.bookTitle}</span>
          <span className="continue-shelf-chapter">{main.chapterTitle}</span>
          <span className="continue-shelf-progress">
            <span className="continue-shelf-track" aria-hidden="true">
              <span className="continue-shelf-fill" style={{ width: `${percent(main.scrollRatio)}%` }} />
            </span>
            <span>{readLabel(main)}</span>
          </span>
        </div>
        <button type="button" className="btn btn-primary btn-sm continue-shelf-go" onClick={() => onOpen(main)}>
          ▶ Continue
        </button>
      </div>
      {others.length > 0 && (
        <div className="continue-shelf-others">
          <span className="continue-shelf-others-label">Also reading:</span>
          {others.map(r => (
            <button
              key={r.bookId}
              type="button"
              className="btn-link continue-shelf-link"
              title={`Continue “${r.bookTitle}” at ${r.chapterTitle}`}
              onClick={() => onOpen(r)}
            >
              <span className="continue-shelf-link-book">{r.bookTitle}</span>
              <span className="continue-shelf-link-meta"> · {readLabel(r)}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export default function LibraryPage() {
  const booksQuery = useBooks();
  const books = booksQuery.data ?? NONE;
  const loading = booksQuery.isPending;
  const categories = useCategories().data ?? NONE;
  const recentReads = useRecentReads().data ?? NONE;
  const queryClient = useQueryClient();
  const refresh = useRefresh();
  const [showForm, setShowForm] = useState(false);
  const [editBook, setEditBook] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [showJsonImport, setShowJsonImport] = useState(false);
  const [showMigration, setShowMigration] = useState(false);
  const [collectTarget, setCollectTarget] = useState(null);
  const [search, setSearch] = useState(() => sessionStorage.getItem('library-search') || '');
  const [sortBy, setSortBy] = useState(() => sessionStorage.getItem('library-sort') || 'title-asc');
  const [filterRating, setFilterRating] = useState(() => Number(sessionStorage.getItem('library-rating')) || 0); // 0 = all
  const [filterCategory, setFilterCategory] = useState(() => sessionStorage.getItem('library-category') || ''); // '' = all
  const [filterStatus, setFilterStatus] = useState(() => sessionStorage.getItem('library-status') || ''); // '' = all
  const [viewMode, setViewMode] = useState(() => localStorage.getItem('library-view') || 'grid');
  const [brokenCovers, setBrokenCovers] = useState(() => new Set());
  const navigate = useNavigate();
  const openPassages = (book) => navigate(`/passages?book=${book.id}`);
  const continueReading = (read) => navigate(`/book/${read.bookId}`, {
    state: { openExplanation: { chapterId: read.chapterId, scrollRatio: read.scrollRatio } },
  });

  useEffect(() => { localStorage.setItem('library-view', viewMode); }, [viewMode]);

  useEffect(() => { sessionStorage.setItem('library-search', search); }, [search]);
  useEffect(() => { sessionStorage.setItem('library-sort', sortBy); }, [sortBy]);
  useEffect(() => { sessionStorage.setItem('library-rating', String(filterRating)); }, [filterRating]);
  useEffect(() => { sessionStorage.setItem('library-category', filterCategory); }, [filterCategory]);
  useEffect(() => { sessionStorage.setItem('library-status', filterStatus); }, [filterStatus]);

  const markCoverBroken = (id) => setBrokenCovers(prev => {
    if (prev.has(id)) return prev;
    const next = new Set(prev);
    next.add(id);
    return next;
  });

  // Immediate feedback for rating/status; refresh() then confirms it (or puts it back on failure).
  const updateBook = (bookId, change) =>
    queryClient.setQueryData(queryKeys.books, list => list?.map(b => (b.id === bookId ? { ...b, ...change } : b)));

  const handleSave = async (form) => {
    const saved = await attempt('Could not save the book', () => (editBook
      ? bookApi.update(editBook.id, form)
      : bookApi.create(form)));
    if (!saved) return;
    setShowForm(false);
    setEditBook(null);
    refresh();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    if (!await attempt('Could not delete the book', () => bookApi.delete(deleteTarget.id))) return;
    setDeleteTarget(null);
    refresh();
  };

  const handleRateBook = async (book, star) => {
    const newRating = book.rating === star ? null : star;
    updateBook(book.id, { rating: newRating });
    // On failure refresh() restores the stored rating.
    await attempt('Could not change the rating', () => bookApi.update(book.id, { ...book, rating: newRating }));
    refresh();
  };

  const handleStatusChange = async (book, status) => {
    const newStatus = status || null;
    updateBook(book.id, { readingStatus: newStatus });
    await attempt('Could not change the reading status', () => bookApi.update(book.id, { ...book, readingStatus: newStatus }));
    refresh();
  };

  const handleJsonImport = async (parsed) => {
    await importApi.books(bookImport(parsed));
    await refresh();
  };

  if (loading) return <div className="loading">Loading library</div>;
  // A failed load is not an empty library (BUG-19).
  if (booksQuery.error && !booksQuery.data) {
    return (
      <div>
        <div className="page-header">
          <div>
            <h1 className="page-title">My Library</h1>
            <div className="page-ornament" />
          </div>
        </div>
        <LoadError what="the library" error={booksQuery.error} onRetry={booksQuery.refetch} />
      </div>
    );
  }

  const q = search.trim().toLowerCase();
  const filteredBooks = books
    .filter(b => {
      const matchesSearch = !q || b.title?.toLowerCase().includes(q) || b.author?.toLowerCase().includes(q);
      const matchesRating = filterRating === 0 || (b.rating ?? 0) >= filterRating;
      const matchesCategory = !filterCategory || (b.category || '').split(';').map(c => c.trim()).includes(filterCategory);
      const matchesStatus = !filterStatus || b.readingStatus === filterStatus;
      return matchesSearch && matchesRating && matchesCategory && matchesStatus;
    })
    .sort((a, b) => {
      if (sortBy === 'title-asc') return (a.title || '').localeCompare(b.title || '');
      if (sortBy === 'title-desc') return (b.title || '').localeCompare(a.title || '');
      if (sortBy === 'author-asc') return (a.author || '').localeCompare(b.author || '');
      if (sortBy === 'author-desc') return (b.author || '').localeCompare(a.author || '');
      if (sortBy === 'rating-desc') return (b.rating ?? 0) - (a.rating ?? 0);
      if (sortBy === 'rating-asc') return (a.rating ?? 0) - (b.rating ?? 0);
      return 0;
    });

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">My Library</h1>
          <div className="page-ornament" />
        </div>
        <div style={{ display: 'flex', gap: '0.75rem' }}>
          <button className="btn btn-secondary" onClick={() => setShowMigration(true)}>
            ⇄ Migrate
          </button>
          <button className="btn btn-secondary" onClick={() => setShowJsonImport(true)}>
            { '{}'} Import JSON
          </button>
          <button className="btn btn-primary" onClick={() => { setEditBook(null); setShowForm(true); }}>
            + Add Book
          </button>
        </div>
      </div>

      {books.length > 0 && <ContinueReadingShelf reads={recentReads} onOpen={continueReading} />}

      {books.length > 0 && (
        <div className="library-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <input
              className="library-search"
              type="search"
              placeholder="Search by title or author…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <select
              className="library-sort"
              value={sortBy}
              onChange={e => setSortBy(e.target.value)}
            >
              <option value="title-asc">Title A → Z</option>
              <option value="title-desc">Title Z → A</option>
              <option value="author-asc">Author A → Z</option>
              <option value="author-desc">Author Z → A</option>
              <option value="rating-desc">Rating ★ High → Low</option>
              <option value="rating-asc">Rating ★ Low → High</option>
            </select>
            {categories.length > 0 && (
              <select
                className="library-sort"
                value={filterCategory}
                onChange={e => setFilterCategory(e.target.value)}
              >
                <option value="">All Categories</option>
                {categories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
            <select
              className="library-sort"
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value)}
            >
              <option value="">All Status</option>
              <option value="WANT_TO_READ">Want to Read</option>
              <option value="READING">Reading</option>
              <option value="FINISHED">Finished</option>
            </select>
            <span className="library-count">
              {q || filterRating > 0 || filterCategory || filterStatus ? `${filteredBooks.length} / ${books.length}` : books.length} book{books.length !== 1 ? 's' : ''}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>Filter by rating:</span>
            {[1, 2, 3, 4, 5].map(star => (
              <span
                key={star}
                onClick={() => setFilterRating(filterRating === star ? 0 : star)}
                style={{ cursor: 'pointer', fontSize: '1.4rem', color: filterRating >= star ? '#f5a623' : '#ccc' }}
                title={`Show ≥ ${star} star${star > 1 ? 's' : ''}`}
              >★</span>
            ))}
            {filterRating > 0 && (
              <span
                onClick={() => setFilterRating(0)}
                style={{ cursor: 'pointer', fontSize: '0.8rem', color: 'var(--text-muted)', marginLeft: '0.25rem' }}
              >✕ Clear</span>
            )}
            <div className="view-switcher" style={{ marginLeft: 'auto' }}>
              {[
                { key: 'grid', icon: '▦', label: 'Card view' },
                { key: 'list', icon: '☰', label: 'List view' },
                { key: 'compact', icon: '▪', label: 'Compact view' },
              ].map(v => (
                <button
                  key={v.key}
                  type="button"
                  className={`view-switch-btn ${viewMode === v.key ? 'active' : ''}`}
                  onClick={() => setViewMode(v.key)}
                  title={v.label}
                >{v.icon}</button>
              ))}
            </div>
          </div>
        </div>
      )}

      {books.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">📚</div>
          <p className="empty-state-text">Your library is empty. Add your first book to get started!</p>
          <button className="btn btn-primary" onClick={() => setShowForm(true)}>+ Add Your First Book</button>
        </div>
      ) : filteredBooks.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">🔍</div>
          <p className="empty-state-text">No books match your current filters.</p>
        </div>
      ) : (
        <div className={viewMode === 'list' ? 'book-list' : viewMode === 'compact' ? 'book-compact' : 'book-grid'}>
          {filteredBooks.map(book => (
            viewMode === 'list' ? (
              <div
                key={book.id}
                className="book-list-item"
                onClick={() => navigate(`/book/${book.id}`)}
              >
                {book.coverUrl && !brokenCovers.has(book.id)
                  ? <img className="book-list-cover" src={book.coverUrl} alt="" onError={() => markCoverBroken(book.id)} />
                  : <div className="book-list-cover placeholder">📖</div>}
                <div className="book-list-main">
                  <div className="book-list-title" title={book.title}>{book.title}</div>
                  <div className="book-list-author">{book.author || 'Unknown author'}</div>
                </div>
                <ReadingStatusControl status={book.readingStatus} onChange={s => handleStatusChange(book, s)} />
                <div className="book-list-rating" onClick={e => e.stopPropagation()}>
                  {[1, 2, 3, 4, 5].map(star => (
                    <span
                      key={star}
                      onClick={() => handleRateBook(book, star)}
                      style={{ cursor: 'pointer', fontSize: '1rem', color: (book.rating ?? 0) >= star ? '#f5a623' : '#ccc' }}
                      title={`Rate ${star} star${star > 1 ? 's' : ''}`}
                    >★</span>
                  ))}
                </div>
                <span className="book-list-meta">{book.chapterCount ?? 0} ch.</span>
                <MarksBadge book={book} onOpen={openPassages} />
                <div className="book-list-actions" onClick={e => e.stopPropagation()}>
                  <button className="btn-icon" title="Collect" onClick={() => setCollectTarget(book)}>🗂️</button>
                  <button className="btn-icon" title="Edit" onClick={() => { setEditBook(book); setShowForm(true); }}>✏️</button>
                  <button className="btn-icon" title="Delete" onClick={() => setDeleteTarget(book)}>🗑️</button>
                </div>
              </div>
            ) : viewMode === 'compact' ? (
              <div
                key={book.id}
                className="book-compact-item"
                onClick={() => navigate(`/book/${book.id}`)}
                title={`${book.title}${book.author ? ' — ' + book.author : ''}`}
              >
                {book.coverUrl && !brokenCovers.has(book.id)
                  ? <img className="book-compact-cover" src={book.coverUrl} alt="" onError={() => markCoverBroken(book.id)} />
                  : <div className="book-compact-cover placeholder">📖</div>}
                <div className="book-compact-title">{book.title}</div>
                <div className="book-compact-author">{book.author || 'Unknown author'}</div>
                {(book.rating ?? 0) > 0 && (
                  <div className="book-compact-rating">
                    {'★'.repeat(book.rating)}<span className="book-compact-rating-dim">{'★'.repeat(5 - book.rating)}</span>
                  </div>
                )}
              </div>
            ) : (
            <div
              key={book.id}
              className={`book-card ${book.coverUrl && !brokenCovers.has(book.id) ? 'has-cover' : ''}`}
              onClick={() => navigate(`/book/${book.id}`)}
            >
              {book.coverUrl && !brokenCovers.has(book.id) && (
                <div className="book-card-cover">
                  <img src={book.coverUrl} alt="" onError={() => markCoverBroken(book.id)} />
                </div>
              )}
              <div className="book-card-content">
                <div className="book-card-title">{book.title}</div>
                <div className="book-card-author">{book.author || 'Unknown author'}</div>
                <div style={{ margin: '0.3rem 0' }}>
                  <ReadingStatusControl status={book.readingStatus} onChange={s => handleStatusChange(book, s)} />
                </div>
                {book.category && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginBottom: '0.4rem' }}>
                    {book.category.split(';').map((cat, idx) => {
                      const trimmed = cat.trim();
                      return trimmed ? <span key={idx} className="book-card-category">{trimmed}</span> : null;
                    })}
                  </div>
                )}
                <div style={{ display: 'flex', gap: '0.1rem', margin: '0.35rem 0' }} onClick={e => e.stopPropagation()}>
                  {[1, 2, 3, 4, 5].map(star => (
                    <span
                      key={star}
                      onClick={() => handleRateBook(book, star)}
                      style={{ cursor: 'pointer', fontSize: '1.1rem', color: (book.rating ?? 0) >= star ? '#f5a623' : '#ccc' }}
                      title={`Rate ${star} star${star > 1 ? 's' : ''}`}
                    >★</span>
                  ))}
                </div>
                {book.description && <div className="book-card-desc">{book.description}</div>}
                <div className="book-card-meta">
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    {book.chapterCount ?? 0} chapters
                    <MarksBadge book={book} onOpen={openPassages} />
                  </span>
                  <span style={{ display: 'flex', gap: '0.25rem' }}>
                    <button
                      className="btn-icon"
                      title="Collect"
                      onClick={e => { e.stopPropagation(); setCollectTarget(book); }}
                    >🗂️</button>
                    <button
                      className="btn-icon"
                      title="Edit"
                      onClick={e => { e.stopPropagation(); setEditBook(book); setShowForm(true); }}
                    >✏️</button>
                    <button
                      className="btn-icon"
                      title="Delete"
                      onClick={e => { e.stopPropagation(); setDeleteTarget(book); }}
                    >🗑️</button>
                  </span>
                </div>
              </div>
            </div>
            )
          ))}
        </div>
      )}

      {showForm && (
        <BookForm
          key={editBook?.id ?? 'new'}
          book={editBook}
          onSave={handleSave}
          onClose={() => { setShowForm(false); setEditBook(null); }}
          onCategoryChange={refresh}
        />
      )}

      {showJsonImport && (
        <JsonImportModal
          title="Import Book(s) from JSON"
          placeholder={BOOK_JSON_HINT}
          onImport={handleJsonImport}
          onClose={() => setShowJsonImport(false)}
          addOnly
        />
      )}

      {showMigration && (
        <Suspense fallback={null}>
          <BookMigrationModal
            books={books}
            onClose={() => setShowMigration(false)}
            onImported={refresh}
          />
        </Suspense>
      )}

      {deleteTarget && (
        <ConfirmDialog
          message={`Are you sure you want to delete "${deleteTarget.title}"? All chapters and explanations will be lost.`}
          onConfirm={handleDelete}
          onClose={() => setDeleteTarget(null)}
        />
      )}

      {collectTarget && (
        <AddToCollectionModal
          bookId={collectTarget.id}
          bookTitle={collectTarget.title}
          onClose={() => setCollectTarget(null)}
        />
      )}
    </div>
  );
}
