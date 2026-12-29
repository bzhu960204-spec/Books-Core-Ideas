import { useState } from 'react';
import { percent } from '../../utils/readingProgress';
import { BOOKMARK_NOTE_MAX } from './BookmarkForm';

// "May 3, 2:14 PM".
function formatTime(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/**
 * One bookmark: where it is (`showBook` / `showChapter` add the book and chapter), the
 * first words there, and its note, which can be written or changed in place.
 * `onUpdateNote(id, note)` rejects when saving failed (the editor then stays open);
 * `onOpen` jumps to the bookmark, `onDelete` asks to remove it.
 */
export default function BookmarkItem({ bookmark, showBook = false, showChapter = false, onOpen, onUpdateNote, onDelete }) {
  const [draft, setDraft] = useState(null); // the note being edited, null when not editing
  const [busy, setBusy] = useState(false);

  const saveNote = async () => {
    setBusy(true);
    try {
      await onUpdateNote(bookmark.id, draft.trim());
      setDraft(null);
    } catch {
      // reported by the caller; keep editing
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="bookmark-item">
      <div className="bookmark-item-head">
        {showBook && (
          <span className="bookmark-item-book">
            {bookmark.bookTitle}{bookmark.bookAuthor ? ` · ${bookmark.bookAuthor}` : ''}
          </span>
        )}
        {showChapter && <span className="bookmark-item-chapter">{bookmark.chapterTitle || 'Chapter'}</span>}
        {bookmark.scrollRatio != null && <span className="bookmark-position">~{percent(bookmark.scrollRatio)}%</span>}
        <span className="bookmark-item-time">{formatTime(bookmark.createdAt)}</span>
      </div>
      {bookmark.excerpt && <p className="bookmark-excerpt">“{bookmark.excerpt}…”</p>}
      {draft === null ? (
        bookmark.note && <p className="bookmark-note">{bookmark.note}</p>
      ) : (
        <div className="bookmark-note-editor">
          <textarea
            className="bookmark-note-input"
            rows={3}
            maxLength={BOOKMARK_NOTE_MAX}
            aria-label="Bookmark note"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveNote(); }
              if (e.key === 'Escape') { e.stopPropagation(); setDraft(null); }
            }}
            autoFocus
          />
          <div className="bookmark-item-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDraft(null)} disabled={busy}>Cancel</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={saveNote} disabled={busy}>
              {busy ? 'Saving…' : 'Save note'}
            </button>
          </div>
        </div>
      )}
      {draft === null && (
        <div className="bookmark-item-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onOpen(bookmark)}>Open</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDraft(bookmark.note || '')}>
            {bookmark.note ? 'Edit note' : 'Add note'}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onDelete(bookmark)}>Delete</button>
        </div>
      )}
    </article>
  );
}
