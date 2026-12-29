import { useState } from 'react';
import NoteMarkdown from '../notes/NoteMarkdown';

const QUOTE_PREVIEW_CHARS = 280;
const NOTE_PREVIEW_CHARS = 400;
const NOTE_PREVIEW_LINES = 8;

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

// One saved passage: quote, note, time and its actions. Clicking the quote or
// Add / Edit note opens the panel's focus dialog; notes are edited only there.
// `source` (optional) is shown above the quote, e.g. the book and chapter.
export default function MarkItem({
  mark,
  source = null,
  onFocus,
  onJump,
  onRelink,
  onDelete,
}) {
  const [expanded, setExpanded] = useState(false);
  const [noteExpanded, setNoteExpanded] = useState(false);
  const orphaned = !!mark.orphaned;

  const long = mark.quote.length > QUOTE_PREVIEW_CHARS;
  const shown = long && !expanded ? `${mark.quote.slice(0, QUOTE_PREVIEW_CHARS).trimEnd()}…` : mark.quote;
  const note = mark.note || '';
  const longNote = note.length > NOTE_PREVIEW_CHARS || note.split('\n').length > NOTE_PREVIEW_LINES;

  const openFromQuote = (e) => {
    // Dragging to select text for copying must not open the dialog.
    const selection = window.getSelection?.();
    if (selection && !selection.isCollapsed && selection.toString() !== ''
      && e.currentTarget.contains(selection.anchorNode)) return;
    onFocus(mark);
  };

  const onQuoteKeyDown = (e) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onFocus(mark);
    }
  };

  return (
    <article className={`marks-item${orphaned ? ' is-orphaned' : ''}`} data-mark-id={mark.id}>
      {source && <div className="marks-source">{source}</div>}
      <blockquote
        className="marks-quote is-clickable"
        role="button"
        tabIndex={0}
        title="Focus on this passage"
        aria-label="Focus on this passage"
        onClick={openFromQuote}
        onKeyDown={onQuoteKeyDown}
      >{shown}</blockquote>
      {long && (
        <button
          type="button"
          className="btn-link marks-expand"
          onClick={() => setExpanded(prev => !prev)}
        >
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}
      {note && (
        <NoteMarkdown className={`marks-note${longNote && !noteExpanded ? ' is-collapsed' : ''}`}>{note}</NoteMarkdown>
      )}
      {longNote && (
        <button
          type="button"
          className="btn-link marks-expand"
          onClick={() => setNoteExpanded(prev => !prev)}
        >
          {noteExpanded ? 'Collapse note' : 'Expand note'}
        </button>
      )}
      <div className="marks-meta">
        <span>{formatTime(mark.createdAt)}</span>
        {mark.source === 'phone' && (
          <span className="marks-phone" title="Saved on the phone" aria-label="Saved on the phone">📱</span>
        )}
        {orphaned && (
          <span className="marks-stale" title="The explanation was edited and this text is no longer in it">
            ⚠ Orphaned
          </span>
        )}
        <span style={{ flex: 1 }} />
        <span className="marks-actions">
          {orphaned
            ? <IconButton label="Re-link" title="Re-link to new text" onClick={() => onRelink(mark)}>↻</IconButton>
            : <IconButton label="Jump to" title="Jump to it in the explanation" onClick={() => onJump(mark)}>↗</IconButton>}
          <IconButton
            label={mark.note ? 'Edit note' : 'Add note'}
            onClick={() => onFocus(mark, { editNote: true })}
          >✎</IconButton>
          <IconButton label="Delete" className="is-danger" onClick={() => onDelete(mark)}>🗑</IconButton>
        </span>
      </div>
    </article>
  );
}

function IconButton({ label, title = label, className = '', onClick, children }) {
  return (
    <button
      type="button"
      className={`marks-action ${className}`}
      aria-label={label}
      title={title}
      onClick={onClick}
    >{children}</button>
  );
}
