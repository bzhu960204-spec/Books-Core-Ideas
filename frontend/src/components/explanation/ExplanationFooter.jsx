import { highlightsSupported } from '../../utils/explanationAnchor';

// The reader's bottom bar. Editing: fullscreen, images (when the chapter has any), Cancel
// (only when there is saved content to return to), Save. Reading: fullscreen, images,
// outline (when the text has enough headings), font size, highlights, favorite, the
// chapter's bookmarks (when it has any), Add bookmark, Delete, Close, Edit.
export default function ExplanationFooter({
  editing,
  fullscreen,
  onToggleFullscreen,
  imageCount = 0,
  imagePanelOpen = false,
  onToggleImagePanel,
  hasOutline = false,
  outlineOpen = false,
  onToggleOutline,
  hasContent,
  saving,
  onCancelEdit,
  onSave,
  prefs,
  favorite = false,
  onToggleFavorite,
  bookmarkCount = 0,
  bookmarkSaved = false,
  onShowBookmarks,
  onAddBookmark,
  onDelete,
  onClose,
  onEdit,
}) {
  const imagesToggle = imageCount > 0 && (
    <button
      type="button"
      className="btn btn-secondary btn-sm"
      onClick={onToggleImagePanel}
      aria-pressed={imagePanelOpen}
      title={imagePanelOpen ? 'Hide the chapter images' : 'Show the chapter images beside the text'}
      style={{ marginLeft: '0.35rem' }}
    >
      {imagePanelOpen ? '🖼 Hide Images' : `🖼 Images (${imageCount})`}
    </button>
  );

  return (
    <footer className="review-reader-actions">
      {editing ? (
        <>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onToggleFullscreen}
            title={fullscreen ? 'Exit fullscreen (Esc)' : 'Distraction-free editing'}
          >
            {fullscreen ? '⤡ Exit Fullscreen' : '⛶ Fullscreen'}
          </button>
          {imagesToggle}
          <span style={{ flex: 1 }} />
          {hasContent && (
            <button
              className="btn btn-secondary btn-sm"
              onClick={onCancelEdit}
              disabled={saving}
            >
              Cancel
            </button>
          )}
          <button className="btn btn-primary btn-sm" onClick={onSave} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onToggleFullscreen}
            title={fullscreen ? 'Exit fullscreen (Esc)' : 'Distraction-free reading'}
          >
            {fullscreen ? '⤡ Exit Fullscreen' : '⛶ Fullscreen'}
          </button>
          {imagesToggle}
          {hasOutline && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              data-outline-toggle
              onClick={onToggleOutline}
              aria-pressed={outlineOpen}
              title="Jump to a heading"
              style={{ marginLeft: '0.35rem' }}
            >
              ☰ Outline
            </button>
          )}
          <div className="reader-font-controls" role="group" aria-label="Font size">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={prefs.shrinkFont}
              disabled={!prefs.canShrinkFont}
              title="Smaller text"
              aria-label="Smaller text"
            >
              A−
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={prefs.growFont}
              disabled={!prefs.canGrowFont}
              title="Larger text"
              aria-label="Larger text"
            >
              A+
            </button>
          </div>
          {highlightsSupported() && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={prefs.toggleHighlights}
              aria-pressed={prefs.showHighlights}
              title={prefs.showHighlights ? 'Hide highlights of saved passages' : 'Show highlights of saved passages'}
              style={{ marginLeft: '0.35rem' }}
            >
              🖍 Highlights: {prefs.showHighlights ? 'On' : 'Off'}
            </button>
          )}
          <span style={{ flex: 1 }} />
          {hasContent && onToggleFavorite && (
            <button
              type="button"
              className={`btn btn-secondary btn-sm reader-favorite${favorite ? ' reader-favorite--on' : ''}`}
              onClick={onToggleFavorite}
              aria-pressed={favorite}
              title={favorite ? 'Remove from Favorite Chapters' : 'Add to Favorite Chapters, to find it again later'}
            >
              {favorite ? '★ Favorited' : '☆ Favorite'}
            </button>
          )}
          {bookmarkCount > 0 && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onShowBookmarks}
              title="Your bookmarks in this chapter"
              aria-label={`Bookmarks in this chapter (${bookmarkCount})`}
            >
              🔖 {bookmarkCount}
            </button>
          )}
          {hasContent && (
            <button
              className="btn btn-primary btn-sm"
              onClick={onAddBookmark}
              title="Bookmark this spot, with a note if you like, to come back to it"
            >
              {bookmarkSaved ? '✓ Bookmarked' : '🔖 Add bookmark'}
            </button>
          )}
          <button className="btn btn-danger btn-sm" onClick={onDelete}>
            🗑️ Delete
          </button>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
          <button className="btn btn-primary btn-sm" onClick={onEdit}>
            ✏️ Edit
          </button>
        </>
      )}
    </footer>
  );
}
