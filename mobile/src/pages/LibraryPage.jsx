import { useCallback, useMemo, useState } from 'react'
import BookList from '../components/BookList.jsx'
import { BookRow, FolderRow } from '../components/rows.jsx'
import { TopBar, Status } from '../components/ui.jsx'
import { useImport } from '../components/useImport.jsx'
import { buildCollectionTree, countBooks, listBooksWithProgress, recentBooks } from '../data/library.js'
import {
  SORTS, STATUS_FILTERS, filterByStatus, loadShelfPrefs, saveShelfPrefs, sortBooks, statusCounts,
} from '../data/shelf.js'
import { navigate, paths } from '../router.js'
import { useAsync } from '../util.js'

async function loadLibrary() {
  const books = await listBooksWithProgress()
  return { books, recent: await recentBooks(books) }
}

export default function LibraryPage({ tab = 'shelf' }) {
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((v) => v + 1), [])
  const { data, error, loading } = useAsync(loadLibrary, [version])
  const { button, panel, importing } = useImport(reload)
  const [query, setQuery] = useState('')
  const [prefs, setPrefs] = useState(loadShelfPrefs)
  const choose = (patch) => setPrefs((p) => {
    const next = { ...p, ...patch }
    saveShelfPrefs(next)
    return next
  })

  const books = useMemo(() => data?.books ?? [], [data])
  const tree = useMemo(() => buildCollectionTree(books), [books])
  const counts = useMemo(() => statusCounts(books), [books])
  const q = query.trim().toLowerCase()
  const matching = q
    ? books.filter((b) => b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q))
    : books
  const filtered = sortBooks(filterByStatus(matching, prefs.status), prefs.sort)
  // The chosen status stays offered even when no book has it any more, so it can be cleared.
  const chips = prefs.status !== 'all' && !counts.some((c) => c.id === prefs.status)
    ? [...counts, { ...STATUS_FILTERS.find((f) => f.id === prefs.status), count: 0 }]
    : counts

  return (
    <div className="page">
      <TopBar
        title="书库"
        actions={(
          <>
            {button}
            <a className="icon-btn" href={paths.search()} aria-label="全文搜索" title="全文搜索">🔍</a>
            <a className="icon-btn" href={paths.notes()} aria-label="笔记：收藏、标记和书签" title="笔记">★</a>
            <a className="icon-btn" href={paths.sync()} aria-label="从电脑同步" title="从电脑同步">⇅</a>
            <a className="icon-btn" href={paths.settings()} aria-label="设置">⚙</a>
          </>
        )}
      />
      <main className="content">
        {panel}
        <Status loading={loading && !data} error={error} />

        {data && books.length === 0 && !importing && (
          <div className="empty">
            <p>书库还是空的。</p>
            <p className="muted">在电脑端用 Migrate 导出 ZIP，传到手机上（数据线、网盘、聊天软件都可以），再点右上角“导入 ZIP”。</p>
            <p className="muted">也可以在同一个 Wi-Fi 下 <a className="link-text" href={paths.sync()}>从电脑同步</a>。</p>
          </div>
        )}

        {data?.recent.length > 0 && (
          <section>
            <h2 className="section-title">继续阅读</h2>
            <ul className="list">
              {data.recent.map((r) => (
                <li key={r.bookKey}>
                  <a className="row" href={paths.reader(r.book.dirId, r.chapterKey)}>
                    <div className="row-title">{r.book.title}</div>
                    <div className="muted small">上次读到：{r.chapterTitle}</div>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {books.length > 0 && (
          <>
            <div className="tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === 'shelf'}
                onClick={() => navigate(paths.library(), { replace: true })}>全部 {books.length}</button>
              <button type="button" role="tab" aria-selected={tab === 'folders'}
                onClick={() => navigate(paths.library('folders'), { replace: true })}>书单</button>
            </div>

            {tab === 'folders' ? (
              <ul className="list">
                {tree.root.folders.map((f) => <FolderRow key={f.name} folder={f} count={countBooks(f)} />)}
                {tree.unfiled.length > 0 && (
                  <>
                    <li className="list-label muted small">不在任何书单中</li>
                    {tree.unfiled.map((b) => <BookRow key={b.bookKey} book={b} />)}
                  </>
                )}
              </ul>
            ) : (
              <>
                {books.length > 6 && (
                  <input className="search" type="search" placeholder="搜索书名或作者"
                    value={query} onChange={(e) => setQuery(e.target.value)} />
                )}
                {books.length > 1 && (
                  <div className="shelf-controls">
                    <select className="input shelf-sort" value={prefs.sort} aria-label="排序"
                      onChange={(e) => choose({ sort: e.target.value })}>
                      {SORTS.map((s) => <option key={s.id} value={s.id}>按{s.label}</option>)}
                    </select>
                    {(chips.length > 1 || prefs.status !== 'all') && (
                      <div className="chips wrap" role="group" aria-label="按阅读状态筛选">
                        <button type="button" className={`chip${prefs.status === 'all' ? ' selected' : ''}`}
                          aria-pressed={prefs.status === 'all'} onClick={() => choose({ status: 'all' })}>全部</button>
                        {chips.map((c) => (
                          <button key={c.id} type="button" className={`chip${prefs.status === c.id ? ' selected' : ''}`}
                            aria-pressed={prefs.status === c.id} onClick={() => choose({ status: c.id })}>
                            {c.label} {c.count}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <BookList books={filtered} onDeleted={reload} showSize={prefs.sort === 'size'} />
                {filtered.length === 0 && <p className="muted center">没有符合条件的书</p>}
              </>
            )}
          </>
        )}
      </main>
    </div>
  )
}
