import ReactMarkdown from 'react-markdown';
import { isRead, percent } from '../../utils/readingProgress';

// A chapter row: header with badges and actions. Clicking the header opens the
// chapter's explanation, where it was last read. The ⠿ handle drags it to another
// position or part. `progress` is how far the chapter was read (`lastRead`: it is
// the book's most recent read), `bookmark` its newest bookmark.
// `actions` holds the page's handlers (see BookDetailPage).
export default function ChapterCard({
  chapter,
  idx,
  imagesEnabled,
  progress,
  lastRead,
  bookmark,
  dragHandle,
  dragging,
  dropIndicator,
  actions,
}) {
  const read = isRead(progress);
  const className = ['chapter-item']
    .concat(dragging ? 'chapter-item--dragging' : [], dropIndicator ? `chapter-item--drop-${dropIndicator}` : [])
    .join(' ');

  return (
    <div className={className} data-chapter-id={chapter.id}>
      <div className="chapter-header" onClick={() => actions.openExplanation(chapter.id)}>
        <div className="chapter-header-left">
          <span
            className="chapter-drag-handle"
            draggable
            onClick={e => e.stopPropagation()}
            {...dragHandle}
            title="Drag to reorder this chapter or move it to another part"
          >⠿</span>
          <span className="chapter-number">{chapter.orderIndex || idx + 1}</span>
          <div>
            <div className="chapter-title">{chapter.title}</div>
            {chapter.summary && <div className="chapter-summary"><ReactMarkdown>{chapter.summary}</ReactMarkdown></div>}
          </div>
        </div>
        <div className="chapter-actions" onClick={e => e.stopPropagation()}>
          {progress && (
            <span
              className={['chapter-progress', read && 'chapter-progress--read', lastRead && 'chapter-progress--current']
                .filter(Boolean).join(' ')}
              title={lastRead ? 'Last read here' : (read ? 'Read' : 'Read part of this chapter')}
            >{read ? '✓ Read' : `${percent(progress.scrollRatio)}%`}</span>
          )}          {imagesEnabled && (
            <button
              className="btn-icon image-badge"
              title="Chapter images"
              onClick={() => actions.openImages(chapter.id)}
            >🖼️{chapter.imageCount > 0 ? ` ${chapter.imageCount}` : ''}</button>
          )}
          {(chapter.hasExplanation || chapter.favorite) && (
            <button
              className={`btn-icon chapter-favorite${chapter.favorite ? ' chapter-favorite--on' : ''}`}
              title={chapter.favorite ? 'Remove from Favorite Chapters' : 'Add to Favorite Chapters'}
              aria-pressed={!!chapter.favorite}
              onClick={() => actions.toggleFavorite(chapter)}
            >{chapter.favorite ? '★' : '☆'}</button>
          )}
          <button
            className="btn-icon"
            title={chapter.hasExplanation ? 'View / edit explanation' : 'Add explanation'}
            onClick={() => actions.openExplanation(chapter.id)}
            style={{ opacity: chapter.hasExplanation ? 1 : 0.5 }}
          >📄{chapter.hasExplanation ? '✓' : ''}</button>
          {bookmark && (
            <button
              className="btn-icon"
              title="Open at your bookmark"
              onClick={() => actions.openBookmark(bookmark)}
            >🔖</button>
          )}
          <button
            className="btn-icon"
            title="Edit chapter"
            onClick={() => actions.editChapter(chapter)}
          >✏️</button>
          <button
            className="btn-icon"
            title="Delete chapter"
            onClick={() => actions.deleteChapter(chapter)}
          >🗑️</button>
        </div>
      </div>
    </div>
  );
}
