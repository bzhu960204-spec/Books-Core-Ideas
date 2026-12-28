import { useState } from 'react'
import { Status, TopBar } from '../components/ui.jsx'
import { readingState } from '../data/db.js'
import { deleteBook, loadBook } from '../data/library.js'
import { navigate, paths } from '../router.js'
import { READING_LABEL, formatDate, goBack, useAsync } from '../util.js'

async function loadBookPage(dirId) {
  const data = await loadBook(dirId)
  const key = data.record.bookKey
  const [progress, lastRead, bookmarks] = await Promise.all([
    readingState.listProgress(key),
    readingState.getLastRead(key),
    readingState.listBookmarks(key),
  ])
  return { ...data, progress, lastRead, bookmarks }
}

export default function BookPage({ dirId }) {
  const [version, setVersion] = useState(0)
  const { data, error, loading } = useAsync(() => loadBookPage(dirId), [dirId, version])

  if (!data) {
    return (
      <div className="page">
        <TopBar title="" onBack={() => goBack(paths.library())} />
        <main className="content"><Status loading={loading} error={error} /></main>
      </div>
    )
  }

  const { record, book, chapters, progress, lastRead, bookmarks } = data
  const titleOf = new Map(chapters.map((c) => [c.key, c.chapter.title]))
  const resume = lastRead && titleOf.has(lastRead.chapterKey) ? lastRead : null
  const firstReadable = chapters.find((c) => c.chapter.explanation?.content) ?? chapters[0]
  const desktopBookmarks = chapters.flatMap((c) =>
    (c.chapter.bookmarks ?? []).map((b) => ({ ...b, chapterKey: c.key, chapterTitle: c.chapter.title })))

  async function removeBookmark(id) {
    await readingState.deleteBookmark(id)
    setVersion((v) => v + 1)
  }

  async function removeBook() {
    if (!window.confirm(`从手机上删除《${record.title}》？\n阅读进度和书签会保留，再次导入后可以继续。`)) return
    await deleteBook(record)
    navigate(paths.library(), { replace: true })
  }

  const startsPart = new Set(chapters.filter((c, i) => c.part && c.part !== chapters[i - 1]?.part).map((c) => c.key))
  return (
    <div className="page">
      <TopBar title={record.title} onBack={() => goBack(paths.library())} />
      <main className="content">
        <section className="book-head">
          <h1 className="book-title">{book.title}</h1>
          <div className="muted">{[book.author, book.category].filter(Boolean).join(' · ')}</div>
          <div className="muted small">
            {[book.readingStatus && READING_LABEL[book.readingStatus], `${chapters.length} 章`,
              record.explanationCount < chapters.length ? `${record.explanationCount} 章有讲解` : null,
              `导入于 ${formatDate(record.importedAt)}`].filter(Boolean).join(' · ')}
          </div>
          {book.description && <p className="book-desc">{book.description}</p>}
          {chapters.length > 0 && (
            <a className="btn primary block" href={paths.reader(dirId, resume ? resume.chapterKey : firstReadable.key)}>
              {resume ? `继续阅读：${resume.chapterTitle ?? titleOf.get(resume.chapterKey)}` : '开始阅读'}
            </a>
          )}
        </section>

        <h2 className="section-title">目录</h2>
        <ul className="list toc">
          {chapters.map(({ chapter, part, key }) => {
            const p = progress.get(key)
            const hasText = !!chapter.explanation?.content
            return [
              startsPart.has(key) && <li key={`part-${key}`} className="toc-part">{part.title}</li>,
              <li key={key}>
                <a className={`row toc-row${hasText ? '' : ' dim'}`} href={paths.reader(dirId, key)}>
                  <span className="grow">
                    {chapter.favorite && <span className="star" title="收藏">★ </span>}
                    {chapter.title}
                  </span>
                  <span className="toc-flags muted small">
                    {chapter.marks?.length ? <span>✎{chapter.marks.length}</span> : null}
                    {chapter.images?.length ? <span>🖼{chapter.images.length}</span> : null}
                    {!hasText && <span>无讲解</span>}
                    {p && <span className="progress-pill">{Math.round(p.scrollRatio * 100)}%</span>}
                  </span>
                </a>
              </li>,
            ]
          })}
        </ul>

        {bookmarks.length > 0 && (
          <>
            <h2 className="section-title">我的书签</h2>
            <ul className="list">
              {bookmarks.map((b) => (
                <li key={b.id} className="row-with-action">
                  <a className="row grow" href={paths.reader(dirId, b.chapterKey, { at: b.scrollRatio })}>
                    <div className="row-title">{titleOf.get(b.chapterKey) ?? b.chapterTitle}</div>
                    {b.excerpt && <div className="muted small clamp">{b.excerpt}</div>}
                    {b.note && <div className="small">📝 {b.note}</div>}
                    <div className="muted small">{formatDate(b.createdAt)} · {Math.round(b.scrollRatio * 100)}%</div>
                  </a>
                  <button type="button" className="icon-btn" aria-label="删除书签" onClick={() => removeBookmark(b.id)}>🗑</button>
                </li>
              ))}
            </ul>
          </>
        )}

        {desktopBookmarks.length > 0 && (
          <>
            <h2 className="section-title">电脑端书签</h2>
            <ul className="list">
              {desktopBookmarks.map((b, i) => (
                <li key={i}>
                  <a className="row" href={paths.reader(dirId, b.chapterKey, { at: b.scrollRatio ?? 0 })}>
                    <div className="row-title">{b.chapterTitle}</div>
                    {b.note && <div className="small">📝 {b.note}</div>}
                    <div className="muted small">{formatDate(b.createdAt)} · {Math.round((b.scrollRatio ?? 0) * 100)}%</div>
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}

        <button type="button" className="btn danger block spaced" onClick={removeBook}>从手机删除这本书</button>
      </main>
    </div>
  )
}
