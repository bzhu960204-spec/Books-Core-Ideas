import { paths } from '../router.js'
import { READING_LABEL } from '../util.js'

export function BookRow({ book }) {
  const meta = [
    book.author,
    book.readingStatus && READING_LABEL[book.readingStatus],
    `${book.chapterCount} 章`,
    book.imageCount ? `${book.imageCount} 图` : null,
    book.markCount ? `${book.markCount} 标记` : null,
  ].filter(Boolean).join(' · ')
  return (
    <li>
      <a className="row" href={paths.book(book.dirId)}>
        <div className="row-title">{book.title}</div>
        <div className="muted small">{meta}</div>
      </a>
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
