import { useMemo, useState } from 'react'
import { DeletedMarks } from '../components/markEditing.jsx'
import { useMarkEditing } from '../components/useMarkEditing.jsx'
import { BookmarkRow, FavoriteRow, MarkDetail, MarkRow } from '../components/notes.jsx'
import { ProgressLine } from '../components/rows.jsx'
import { ConfirmSheet, Sheet, Status, TopBar } from '../components/ui.jsx'
import { bookProgress, recentChapters } from '../data/bookProgress.js'
import { markEditStore, readingState } from '../data/db.js'
import { deleteBook, ensureSize, loadBook } from '../data/library.js'
import { markWhere, pendingDeletes } from '../data/markEdits.js'
import { collectNotes, extractNotes, groupNotes, markRef, sortNotes } from '../data/notes.js'
import { navigate, paths } from '../router.js'
import { READING_LABEL, formatDate, formatSize, goBack, useAsync } from '../util.js'

async function loadBookPage(dirId) {
  const data = await loadBook(dirId)
  const key = data.record.bookKey
  const [progress, lastRead, bookmarks, markEdits, sized] = await Promise.all([
    readingState.listProgress(key),
    readingState.getLastRead(key),
    readingState.listBookmarks(key),
    markEditStore.listByBook(key),
    ensureSize(data.record).catch(() => data.record),
  ])
  return { ...data, progress, lastRead, bookmarks, markEdits, sizeBytes: sized.sizeBytes }
}

const TABS = [
  { id: 'toc', label: '目录' },
  { id: 'favorites', label: '收藏' },
  { id: 'marks', label: '标记' },
  { id: 'bookmarks', label: '书签' },
]

export default function BookPage({ dirId, tab = 'toc' }) {
  const [version, setVersion] = useState(0)
  const { data, error, loading } = useAsync(() => loadBookPage(dirId), [dirId, version])
  const [openMark, setOpenMark] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const editing = useMarkEditing({
    onChanged: () => {
      setOpenMark(null)
      setVersion((v) => v + 1)
    },
  })

  const notes = useMemo(() => {
    if (!data) return null
    const record = { ...data.record, notes: extractNotes(data.book) }
    const items = sortNotes(collectNotes([record], data.bookmarks, data.markEdits))
    const marks = items.filter((it) => it.type === 'mark')
    const marksPerChapter = new Map()
    for (const m of marks) marksPerChapter.set(m.chapterKey, (marksPerChapter.get(m.chapterKey) ?? 0) + 1)
    return {
      favorites: items.filter((it) => it.type === 'favorite'),
      marks,
      bookmarks: items.filter((it) => it.type === 'bookmark'),
      marksPerChapter,
      deleted: pendingDeletes(data.markEdits),
    }
  }, [data])

  if (!data) {
    return (
      <div className="page">
        <TopBar title="" onBack={() => goBack(paths.library())} />
        <main className="content"><Status loading={loading} error={error} /></main>
      </div>
    )
  }

  const { record, book, chapters, progress, lastRead } = data
  const titleOf = new Map(chapters.map((c) => [c.key, c.chapter.title]))
  const resume = lastRead && titleOf.has(lastRead.chapterKey) ? lastRead : null
  const alsoRecent = recentChapters(progress, { exclude: resume?.chapterKey, known: titleOf })
  const firstReadable = chapters.find((c) => c.chapter.explanation?.content) ?? chapters[0]
  const tabs = TABS.filter((t) => t.id === 'toc' || notes[t.id].length > 0 || (t.id === 'marks' && notes.deleted.length > 0))
  const current = tabs.some((t) => t.id === tab) ? tab : 'toc'

  async function removeBookmark(item) {
    await readingState.deleteBookmark(item.id)
    setVersion((v) => v + 1)
  }

  async function removeBook() {
    setConfirmDelete(false)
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
              `导入于 ${formatDate(record.importedAt)}`,
              data.sizeBytes ? `占用 ${formatSize(data.sizeBytes)}` : null].filter(Boolean).join(' · ')}
          </div>
          {book.description && <p className="book-desc">{book.description}</p>}
          <ProgressLine progress={bookProgress({ notes: extractNotes(book) }, progress)} />
          {chapters.length > 0 && (
            <a className="btn primary block" href={paths.reader(dirId, resume ? resume.chapterKey : firstReadable.key)}>
              {resume ? `继续阅读：${resume.chapterTitle ?? titleOf.get(resume.chapterKey)}` : '开始阅读'}
            </a>
          )}
          {resume && alsoRecent.length > 0 && (
            <p className="also-recent muted small">
              最近也读过：
              {alsoRecent.map((p) => (
                <a key={p.chapterKey} href={paths.reader(dirId, p.chapterKey)}>
                  {titleOf.get(p.chapterKey)} · {Math.round(p.scrollRatio * 100)}%
                </a>
              ))}
            </p>
          )}
        </section>

        {tabs.length > 1 && (
          <div className="tabs" role="tablist">
            {tabs.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={current === t.id}
                onClick={() => navigate(paths.book(dirId, t.id === 'toc' ? undefined : t.id), { replace: true })}>
                {t.label}{t.id !== 'toc' && ` ${notes[t.id].length}`}
              </button>
            ))}
          </div>
        )}

        {current === 'toc' && (
          <>
            {tabs.length === 1 && <h2 className="section-title">目录</h2>}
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
                        {notes.marksPerChapter.get(key) ? <span>✎{notes.marksPerChapter.get(key)}</span> : null}
                        {chapter.images?.length ? <span>🖼{chapter.images.length}</span> : null}
                        {!hasText && <span>无讲解</span>}
                        {p && <span className="progress-pill">{Math.round(p.scrollRatio * 100)}%</span>}
                      </span>
                    </a>
                  </li>,
                ]
              })}
            </ul>
            <button type="button" className="btn danger block spaced" onClick={() => setConfirmDelete(true)}>从手机删除这本书</button>
          </>
        )}

        {current === 'favorites' && (
          <ul className="list">
            {notes.favorites.map((it) => <FavoriteRow key={it.chapterKey} item={it} />)}
          </ul>
        )}

        {current === 'marks' && groupNotes(notes.marks, (it) => it.chapterKey, (it) => it.chapterTitle).map((g) => (
          <section key={g.key}>
            <h2 className="section-title">{g.title}（{g.items.length}）</h2>
            <ul className="list">
              {g.items.map((it) => <MarkRow key={markRef(it)} item={it} showChapter={false} onOpen={setOpenMark} />)}
            </ul>
          </section>
        ))}
        {current === 'marks' && <DeletedMarks marks={notes.deleted} onRestore={editing.restore} />}

        {current === 'bookmarks' && (
          <ul className="list">
            {notes.bookmarks.map((it, i) => (
              <BookmarkRow key={it.id ?? `d${i}`} item={it} onDelete={removeBookmark} />
            ))}
          </ul>
        )}
      </main>

      <Sheet open={openMark !== null} title="标记" onClose={() => setOpenMark(null)}>
        {openMark && (
          <MarkDetail mark={openMark} bookTitle={record.title} locateLabel="去原文"
            onLocate={() => navigate(paths.reader(dirId, openMark.chapterKey, { mark: markRef(openMark) }))}
            onEdit={(m) => editing.edit(m, markWhere(record, m.chapterKey, m.chapterTitle, m.partTitle))}
            onDelete={(m) => editing.remove(m, markWhere(record, m.chapterKey, m.chapterTitle, m.partTitle))} />
        )}
      </Sheet>
      {editing.ui}
      <ConfirmSheet open={confirmDelete} title="从手机删除这本书" danger confirmLabel="删除"
        message={`从手机上删除《${record.title}》${data.sizeBytes ? `（释放 ${formatSize(data.sizeBytes)}）` : ''}？\n阅读进度和书签会保留，再次同步或导入后可以继续。`}
        onConfirm={removeBook} onCancel={() => setConfirmDelete(false)} />
    </div>
  )
}
