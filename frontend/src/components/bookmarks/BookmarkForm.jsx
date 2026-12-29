import { useEffect, useState } from 'react';
import Modal from '../Modal';
import { percent } from '../../utils/readingProgress';

export const BOOKMARK_NOTE_MAX = 500;

/**
 * "Add bookmark": shows where (position and the first words there) and takes an
 * optional note. Ctrl/⌘+Enter saves, Esc cancels (closing only this dialog, not the
 * reader). `onSave(note)` rejects when saving failed: the dialog then stays open.
 */
export default function BookmarkForm({ spot, onSave, onClose }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onSave(note.trim());
    } catch {
      setBusy(false); // reported by the page; keep the note for another try
    }
  };

  return (
    <Modal title="Add bookmark" onClose={onClose} closeOnEsc={false}>
      <form
        className="bookmark-form"
        onSubmit={(e) => { e.preventDefault(); save(); }}
      >
        <p className="bookmark-form-where">
          <span className="bookmark-position">~{percent(spot.scrollRatio)}%</span>
          {spot.excerpt && <span className="bookmark-excerpt">“{spot.excerpt}…”</span>}
        </p>
        <label className="bookmark-form-label" htmlFor="bookmark-note">Note (optional)</label>
        <textarea
          id="bookmark-note"
          className="bookmark-note-input"
          rows={4}
          maxLength={BOOKMARK_NOTE_MAX}
          placeholder="Why this spot? e.g. the definition of System 1, to come back to…"
          value={note}
          onChange={e => setNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
          }}
          autoFocus
        />
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}
