import Modal from '../Modal';
import BookmarkList from './BookmarkList';

/**
 * A dialog listing bookmarks (see BookmarkList): the chapter's, in the reader, or the
 * book's grouped by `chapters`, on the book page.
 */
export default function BookmarksDialog({ title, bookmarks, chapters = null, onOpen, onUpdateNote, onDelete, onClose }) {
  return (
    <Modal title={title} onClose={onClose} size="lg" className="bookmarks-modal">
      {bookmarks.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">🔖</div>
          <div className="empty-state-text">No bookmarks yet.</div>
          <div className="empty-state-hint">In a chapter’s explanation, use “🔖 Add bookmark” to keep a spot with a note.</div>
        </div>
      ) : (
        <BookmarkList
          bookmarks={bookmarks}
          chapters={chapters}
          onOpen={onOpen}
          onUpdateNote={onUpdateNote}
          onDelete={onDelete}
        />
      )}
    </Modal>
  );
}
