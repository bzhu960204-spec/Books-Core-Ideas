import { useState } from 'react';
import ConfirmDialog from '../ConfirmDialog';
import BookmarkItem from './BookmarkItem';

/**
 * Bookmarks with their notes, each opening, editable and deletable (after a
 * confirmation). With `chapters` (in reading order) they are grouped under their
 * chapter, in that order; otherwise listed as given. `showBook` / `showChapter` are
 * passed to each item. `onDelete(bookmark)` rejects when deleting failed (the
 * confirmation then stays open).
 */
export default function BookmarkList({
  bookmarks, chapters = null, showBook = false, showChapter = false, onOpen, onUpdateNote, onDelete,
}) {
  const [confirming, setConfirming] = useState(null);

  const item = (b) => (
    <BookmarkItem
      key={b.id}
      bookmark={b}
      showBook={showBook}
      showChapter={showChapter}
      onOpen={onOpen}
      onUpdateNote={onUpdateNote}
      onDelete={setConfirming}
    />
  );

  const groups = chapters
    ? chapters
      .map(c => ({ chapter: c, items: bookmarks.filter(b => b.chapterId === c.id) }))
      .filter(g => g.items.length)
    : null;

  const remove = async () => {
    try {
      await onDelete(confirming);
      setConfirming(null);
    } catch {
      // reported by the caller; the dialog stays open
    }
  };

  return (
    <div className="bookmark-list">
      {groups
        ? groups.map(g => (
          <section key={g.chapter.id} className="bookmark-group">
            <h3 className="bookmark-group-title">{g.chapter.title}</h3>
            {g.items.map(item)}
          </section>
        ))
        : bookmarks.map(item)}

      {confirming && (
        <ConfirmDialog
          message={`Delete this bookmark${confirming.note ? ` (“${confirming.note.slice(0, 60)}”)` : ''}?`}
          onConfirm={remove}
          onClose={() => setConfirming(null)}
        />
      )}
    </div>
  );
}
