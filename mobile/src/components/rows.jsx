import { useRef } from 'react'
import { paths } from '../router.js'
import { READING_LABEL, formatSize } from '../util.js'

const LONG_PRESS_MS = 500
const MOVE_TOLERANCE = 10

/**
 * Touch handlers that call onLongPress after holding still for half a second. The click that
 * ends a long press is swallowed: the row may have turned into a checkbox under the finger by
 * then, and must neither open the book nor untick it.
 */
function useLongPress(onLongPress) {
  const timer = useRef(null)
  const start = useRef(null)
  const fired = useRef(false)
  const cancel = () => {
    clearTimeout(timer.current)
    timer.current = null
  }
  return {
    onTouchStart(e) {
      if (!onLongPress || e.touches.length !== 1) return
      fired.current = false
      start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      timer.current = setTimeout(() => {
        fired.current = true
        const swallow = (ev) => {
          ev.preventDefault()
          ev.stopPropagation()
        }
        document.addEventListener('click', swallow, { capture: true, once: true })
        setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 800)
        onLongPress()
      }, LONG_PRESS_MS)
    },
    onTouchMove(e) {
      const t = e.touches[0]
      if (start.current && Math.hypot(t.clientX - start.current.x, t.clientY - start.current.y) > MOVE_TOLERANCE) cancel()
    },
    onTouchEnd(e) {
      cancel()
      // No click after a long press (the swallow above covers browsers that click anyway).
      if (fired.current && e.cancelable) e.preventDefault()
    },
    onTouchCancel: cancel,
    onContextMenu(e) {
      if (onLongPress) e.preventDefault()
    },
  }
}

/** "已读 3/17 章" with a thin bar, once the book has been opened; nothing before that. */
export function ProgressLine({ progress }) {
  if (!progress?.started || !progress.total) return null
  const done = progress.read >= progress.total
  return (
    <div className="book-progress">
      <span className="muted small">{done ? `已读完 ${progress.total} 章` : `已读 ${progress.read}/${progress.total} 章`}</span>
      <span className="progress-track" aria-hidden="true">
        <span className="progress-fill" style={{ width: `${(progress.read / progress.total) * 100}%` }} />
      </span>
    </div>
  )
}

/**
 * A book in a list: a link to the book, or, while `selecting`, a checkbox row that toggles it.
 * `onLongPress` (to start selecting) and `showSize` are optional.
 */
export function BookRow({ book, selecting = false, selected = false, onToggle, onLongPress, showSize = false }) {
  const longPress = useLongPress(onLongPress)
  const meta = [
    book.author,
    book.readingStatus && READING_LABEL[book.readingStatus],
    `${book.chapterCount} 章`,
    book.imageCount ? `${book.imageCount} 图` : null,
    book.favoriteCount ? `★${book.favoriteCount}` : null,
    book.markCount ? `${book.markCount} 标记` : null,
    (showSize || selecting) && book.sizeBytes ? formatSize(book.sizeBytes) : null,
  ].filter(Boolean).join(' · ')
  const body = (
    <>
      <div className="row-title">{book.title}</div>
      <div className="muted small">{meta}</div>
      <ProgressLine progress={book.progress} />
    </>
  )
  if (selecting) {
    return (
      <li>
        <label className="row check-row book-select">
          <input type="checkbox" checked={selected} onChange={() => onToggle(book)} />
          <span className="grow">{body}</span>
        </label>
      </li>
    )
  }
  return (
    <li>
      <a className="row book-link" href={paths.book(book.dirId)} {...longPress}>{body}</a>
    </li>
  )
}

export function FolderRow({ folder, count }) {
  return (
    <li>
      <a className="row folder" href={paths.folder(folder.path)}>
        <span className="folder-icon" aria-hidden="true">📁</span>
        <span className="row-title grow">{folder.name}</span>
        <span className="muted small">{count} 本</span>
      </a>
    </li>
  )
}
