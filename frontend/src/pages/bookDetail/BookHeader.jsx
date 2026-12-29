import ReadingStatusControl from '../../components/ReadingStatusControl';
import { bookReadProgress, percent } from '../../utils/readingProgress';

// Recent reads listed under "Continue reading", besides the most recent one.
const ALSO_RECENT = 2;

// Compact "May 3, 2:14 PM" style timestamp of the last read.
function formatReadTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

// Cover, title, reading status, "continue reading" with the recent reads and how far
// through the book the reader is, and the book-level actions. `progress` is the book's
// reading progress per chapter, most recently read first.
export default function BookHeader({
  book,
  chapters,
  progress,
  markCount,
  bookmarkCount,
  onStatusChange,
  onContinueReading,
  onExportJson,
  onExportExplanations,
  onShowMarks,
  onShowBookmarks,
}) {
  const titleOf = new Map(chapters.map(c => [c.id, c.title]));
  const recent = progress.filter(p => titleOf.has(p.chapterId));
  const lastRead = recent[0] ?? null;
  const alsoRecent = recent.slice(1, 1 + ALSO_RECENT);
  const readProgress = bookReadProgress(chapters, progress);
  return (
    <div className="book-detail-header">
      <div style={{ display: 'flex', gap: '1.5rem', alignItems: 'flex-start' }}>
        {book.coverUrl && (
          <img
            src={book.coverUrl}
            alt={book.title}
            style={{ width: '120px', minHeight: '170px', objectFit: 'cover', borderRadius: '6px', border: '1px solid var(--border)', flexShrink: 0 }}
            onError={e => { e.target.style.display = 'none'; }}
          />
        )}
        <div style={{ flex: 1 }}>
          <h1 className="book-detail-title">{book.title}</h1>
          {book.author && <div className="book-detail-author">by {book.author}</div>}
          <div style={{ margin: '0.5rem 0' }}>
            <ReadingStatusControl status={book.readingStatus} onChange={onStatusChange} />
          </div>
          {book.description && <p className="book-detail-desc">{book.description}</p>}
          {lastRead && (
            <div className="continue-reading">
              <button className="btn btn-primary btn-sm" onClick={() => onContinueReading(lastRead)}>
                ▶ Continue reading
              </button>
              <span className="continue-reading-meta">
                Last read: <strong>{titleOf.get(lastRead.chapterId)}</strong>
                {' · '}{formatReadTime(lastRead.updatedAt)}
                {` · ~${percent(lastRead.scrollRatio)}%`}
              </span>
            </div>
          )}
          {alsoRecent.length > 0 && (
            <div className="continue-reading-recent">
              Also recently:
              {alsoRecent.map(p => (
                <button
                  key={p.chapterId}
                  type="button"
                  className="btn-link"
                  title="Open where you left this chapter"
                  onClick={() => onContinueReading(p)}
                >{titleOf.get(p.chapterId)} · {percent(p.scrollRatio)}%</button>
              ))}
            </div>
          )}
          {readProgress.started && readProgress.total > 0 && (
            <div className="book-read-progress">
              <span>
                {readProgress.read >= readProgress.total
                  ? '✓ All chapters read'
                  : `Read ${readProgress.read}/${readProgress.total} chapter${readProgress.total === 1 ? '' : 's'}`}
              </span>
              <span className="book-read-progress-track" aria-hidden="true">
                <span
                  className="book-read-progress-fill"
                  style={{ width: `${(readProgress.read / readProgress.total) * 100}%` }}
                />
              </span>
            </div>
          )}
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.5rem' }}>
            {book.isbn && (
              <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                ISBN: {book.isbn}
              </span>
            )}
            <button className="btn btn-secondary btn-sm" onClick={onExportJson}>
              📥 Export JSON
            </button>
            <button className="btn btn-secondary btn-sm" onClick={onExportExplanations}>
              📄 Export Explanations
            </button>
            <button className="btn btn-secondary btn-sm" onClick={onShowMarks}>
              📑 Saved Passages ({markCount})
            </button>
            <button className="btn btn-secondary btn-sm" onClick={onShowBookmarks}>
              🔖 Bookmarks ({bookmarkCount})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
