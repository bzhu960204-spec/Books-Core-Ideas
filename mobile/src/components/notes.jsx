// Rows and the mark detail shared by the reader, the book page and the notes page.
import { useMemo, useState } from 'react'
import { normalizeReviewContent } from '@shared/utils/reviewContent.js'
import { markCopyText, plainText } from '../data/notes.js'
import { paths } from '../router.js'
import { copyText, formatDate } from '../util.js'
import { SyncTag } from './markEditing.jsx'

const pct = (ratio) => `${Math.round((ratio ?? 0) * 100)}%`

function Where({ item, showBook }) {
  const parts = [showBook && `《${item.book.title}》`, item.partTitle, item.chapterTitle].filter(Boolean)
  return <span>{parts.join(' · ')}</span>
}

export function FavoriteRow({ item, showBook }) {
  const note = plainText(item.note)
  return (
    <li>
      <a className="row note-row" href={paths.reader(item.book.dirId, item.chapterKey)}>
        <div className="row-title"><span className="star">★ </span>{showBook ? item.book.title : item.chapterTitle}</div>
        {showBook && <div className="muted small"><Where item={item} /></div>}
        {!showBook && item.partTitle && <div className="muted small">{item.partTitle}</div>}
        {note && <div className="small clamp">📝 {note}</div>}
        {item.createdAt && <div className="muted small">收藏于 {formatDate(item.createdAt)}</div>}
      </a>
    </li>
  )
}

export function MarkRow({ item, showBook, showChapter = true, onOpen }) {
  const note = plainText(item.note)
  return (
    <li>
      <button type="button" className="row note-row" onClick={() => onOpen(item)}>
        <div className="mark-quote clamp3">{item.quote}</div>
        {note && <div className="small clamp mark-note">📝 {note}</div>}
        <div className="muted small">
          {(showBook || showChapter) && <><Where item={item} showBook={showBook} />{' · '}</>}
          {formatDate(item.updatedAt ?? item.createdAt)}
          {item.source === 'phone' && ' · 📱'}
          {' '}<SyncTag mark={item} />
        </div>
      </button>
    </li>
  )
}

export function BookmarkRow({ item, showBook, onDelete }) {
  return (
    <li className="row-with-action">
      <a className="row grow note-row" href={paths.reader(item.book.dirId, item.chapterKey, { at: item.scrollRatio ?? 0 })}>
        <div className="row-title">
          <span className="tag">{item.source === 'phone' ? '手机' : '电脑'}</span> {showBook ? item.book.title : item.chapterTitle}
        </div>
        {showBook && <div className="muted small"><Where item={item} /></div>}
        {item.excerpt && <div className="muted small clamp">{item.excerpt}</div>}
        {item.note && <div className="small">📝 {item.note}</div>}
        <div className="muted small">{formatDate(item.createdAt)} · {pct(item.scrollRatio)}</div>
      </a>
      {onDelete && item.source === 'phone' && (
        <button type="button" className="icon-btn" aria-label="删除书签" onClick={() => onDelete(item)}>🗑</button>
      )}
    </li>
  )
}

/**
 * A mark's quote and full note. `onLocate` jumps to it in the text; `missing` says the text
 * no longer contains it. `bookTitle` is for the copied source line. `onEdit` / `onDelete`
 * (given where marks can be changed) offer editing the note and deleting; a mark without a
 * uid (from an older desktop) cannot be changed and says why.
 */
export function MarkDetail({ mark, bookTitle, onLocate, locateLabel = '在正文中定位', missing, onEdit, onDelete, children }) {
  const noteHtml = useMemo(() => normalizeReviewContent(mark.note), [mark])
  const [copied, setCopied] = useState(null)
  const editable = Boolean(mark.uid)

  async function copy() {
    setCopied((await copyText(markCopyText(mark, bookTitle))) ? '已复制' : '复制失败')
    setTimeout(() => setCopied(null), 1800)
  }

  return (
    <div className="mark-detail">
      {mark.chapterTitle && <div className="muted small">{[bookTitle && `《${bookTitle}》`, mark.chapterTitle].filter(Boolean).join(' · ')}</div>}
      <blockquote className="mark-quote">{mark.quote}</blockquote>
      {noteHtml
        ? <div className="review-bank-content mark-note-html" dangerouslySetInnerHTML={{ __html: noteHtml }} />
        : <p className="muted">没有笔记</p>}
      <div className="muted small">
        {formatDate(mark.updatedAt ?? mark.createdAt)}{mark.source === 'phone' && ' · 📱 手机上标记'} <SyncTag mark={mark} />
      </div>
      {missing && <p className="notice small">讲解改过，正文中找不到这段了。</p>}
      <div className="form-actions spaced">
        <button type="button" className="btn" onClick={copy}>{copied ?? '复制'}</button>
        {onLocate && <button type="button" className="btn primary" onClick={onLocate}>{locateLabel}</button>}
      </div>
      {(onEdit || onDelete) && (editable ? (
        <div className="form-actions">
          {onEdit && <button type="button" className="btn" onClick={() => onEdit(mark)}>{mark.note ? '编辑笔记' : '写笔记'}</button>}
          {onDelete && <button type="button" className="btn danger" onClick={() => onDelete(mark)}>删除</button>}
        </div>
      ) : (
        <p className="muted small">请先更新电脑端并重新同步这本书，才能在手机上修改这条标记。</p>
      ))}
      {children}
    </div>
  )
}
