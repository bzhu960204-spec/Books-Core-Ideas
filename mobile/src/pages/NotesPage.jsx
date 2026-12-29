import { useMemo, useState } from 'react'
import { DeletedMarks } from '../components/markEditing.jsx'
import { useMarkEditing } from '../components/useMarkEditing.jsx'
import { BookmarkRow, FavoriteRow, MarkDetail, MarkRow } from '../components/notes.jsx'
import { Sheet, Status, TopBar } from '../components/ui.jsx'
import { markEditStore, readingState } from '../data/db.js'
import { loadLibraryNotes } from '../data/library.js'
import { markWhere, pendingDeletes } from '../data/markEdits.js'
import { filterNotes, groupNotes, markRef, sortNotes } from '../data/notes.js'
import { navigate, paths } from '../router.js'
import { goBack, useAsync } from '../util.js'

const TABS = [
  { id: 'marks', type: 'mark', label: '标记', empty: '还没有标记。阅读时选中文字即可标记，电脑端的标记同步后也会出现在这里。' },
  { id: 'favorites', type: 'favorite', label: '收藏', empty: '还没有收藏的章节。在电脑端收藏章节，同步后会出现在这里。' },
  { id: 'bookmarks', type: 'bookmark', label: '书签', empty: '还没有书签。阅读时点右上角 🔖 可以加书签。' },
]

export default function NotesPage({ tab = 'marks' }) {
  const [version, setVersion] = useState(0)
  const { data, error, loading } = useAsync(
    () => Promise.all([loadLibraryNotes(), markEditStore.listAll()]).then(([items, edits]) => ({ items, edits })),
    [version],
  )
  const items = data?.items
  const [query, setQuery] = useState('')
  const [bookKey, setBookKey] = useState('')
  const [sort, setSort] = useState('book')
  const [openMark, setOpenMark] = useState(null)
  const [random, setRandom] = useState(false)
  const editing = useMarkEditing({
    onChanged: () => {
      setOpenMark(null)
      setVersion((v) => v + 1)
    },
  })
  const deleted = useMemo(() => pendingDeletes(data?.edits ?? []), [data])
  const whereOf = (m) => markWhere(m.book, m.chapterKey, m.chapterTitle, m.partTitle)

  const current = TABS.find((t) => t.id === tab) ?? TABS[0]
  const counts = useMemo(() => {
    const c = { mark: 0, favorite: 0, bookmark: 0 }
    items?.forEach((it) => { c[it.type]++ })
    return c
  }, [items])
  const ofType = useMemo(() => (items ?? []).filter((it) => it.type === current.type), [items, current])
  const books = useMemo(() => {
    const byKey = new Map(ofType.map((it) => [it.book.bookKey, it.book]))
    return [...byKey.values()].sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))
  }, [ofType])
  const shown = useMemo(
    () => sortNotes(filterNotes(ofType, { query, bookKey }), sort),
    [ofType, query, bookKey, sort],
  )

  function switchTab(id) {
    setBookKey('')
    navigate(paths.notes(id), { replace: true })
  }

  function pickRandom() {
    const pool = shown.length ? shown : ofType
    if (!pool.length) return
    let next = pool[Math.floor(Math.random() * pool.length)]
    if (pool.length > 1 && next === openMark) next = pool[(pool.indexOf(next) + 1) % pool.length]
    setRandom(true)
    setOpenMark(next)
  }

  async function removeBookmark(item) {
    await readingState.deleteBookmark(item.id)
    setVersion((v) => v + 1)
  }

  const row = (it, i, showBook) => {
    if (it.type === 'mark') return <MarkRow key={i} item={it} showBook={showBook} onOpen={(m) => { setRandom(false); setOpenMark(m) }} />
    if (it.type === 'favorite') return <FavoriteRow key={i} item={it} showBook={showBook} />
    return <BookmarkRow key={i} item={it} showBook={showBook} onDelete={removeBookmark} />
  }

  return (
    <div className="page">
      <TopBar title="笔记" subtitle="收藏、标记和书签" onBack={() => goBack(paths.library())} />
      <main className="content">
        <Status loading={loading && !items} error={error} />
        {items && (
          <>
            <div className="tabs" role="tablist">
              {TABS.map((t) => (
                <button key={t.id} type="button" role="tab" aria-selected={current.id === t.id}
                  onClick={() => switchTab(t.id)}>{t.label} {counts[t.type]}</button>
              ))}
            </div>

            {ofType.length === 0 ? (
              <>
                <p className="muted center spaced">{current.empty}</p>
                {current.type === 'mark' && <DeletedMarks marks={deleted} showBook onRestore={editing.restore} />}
              </>
            ) : (
              <>
                <input className="search" type="search" placeholder="搜索原文、笔记、章节或书名" value={query}
                  onChange={(e) => setQuery(e.target.value)} />
                {books.length > 1 && (
                  <select className="input notes-book" value={bookKey} aria-label="按书筛选"
                    onChange={(e) => setBookKey(e.target.value)}>
                    <option value="">全部 {books.length} 本书</option>
                    {books.map((b) => <option key={b.bookKey} value={b.bookKey}>{b.title}</option>)}
                  </select>
                )}
                <div className="chips wrap">
                  <button type="button" className={`chip${sort === 'book' ? ' selected' : ''}`} onClick={() => setSort('book')}>按书</button>
                  <button type="button" className={`chip${sort === 'recent' ? ' selected' : ''}`} onClick={() => setSort('recent')}>最近</button>
                  {current.type === 'mark' && <button type="button" className="chip" onClick={pickRandom}>🎲 随机一条</button>}
                </div>

                {shown.length === 0 && <p className="muted center spaced">没有符合条件的{current.label}</p>}
                {sort === 'book'
                  ? groupNotes(shown, (it) => it.book.bookKey, (it) => it.book.title).map((g) => (
                    <section key={g.key}>
                      <h2 className="section-title notes-group">
                        <a href={paths.book(g.items[0].book.dirId, current.id)}>《{g.title}》</a>（{g.items.length}）
                      </h2>
                      <ul className="list">{g.items.map((it, i) => row(it, i, false))}</ul>
                    </section>
                  ))
                  : <ul className="list">{shown.map((it, i) => row(it, i, true))}</ul>}
                {current.type === 'mark' && <DeletedMarks marks={deleted} showBook onRestore={editing.restore} />}
              </>
            )}
          </>
        )}
      </main>

      <Sheet open={openMark !== null} title={random ? '随机回顾' : '标记'} onClose={() => setOpenMark(null)}>
        {openMark && (
          <MarkDetail mark={openMark} bookTitle={openMark.book.title} locateLabel="去原文"
            onLocate={() => navigate(paths.reader(openMark.book.dirId, openMark.chapterKey, { mark: markRef(openMark) }))}
            onEdit={(m) => editing.edit(m, whereOf(m))} onDelete={(m) => editing.remove(m, whereOf(m))}>
            {random && <button type="button" className="btn block spaced" onClick={pickRandom}>换一条</button>}
          </MarkDetail>
        )}
      </Sheet>
      {editing.ui}
    </div>
  )
}
