import { useEffect, useMemo, useState } from 'react'
import { Status, TopBar } from '../components/ui.jsx'
import { loadLibrarySearch } from '../data/library.js'
import { highlightParts, searchLibrary } from '../data/search.js'
import { navigate, paths } from '../router.js'
import { goBack, useAsync } from '../util.js'

const CHAPTERS_SHOWN = 5
const DEBOUNCE_MS = 250

function Highlighted({ text, query }) {
  return highlightParts(text, query).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : p.text))
}

export default function SearchPage({ query: initial = '' }) {
  const [progress, setProgress] = useState(null)
  const { data: entries, error, loading } = useAsync(
    () => loadLibrarySearch((done, total) => setProgress({ done, total })), [],
  )
  const [input, setInput] = useState(initial)
  const [query, setQuery] = useState(initial)
  const [expanded, setExpanded] = useState(() => new Set())

  // Search after a pause in typing; the query goes into the URL so "back" from a result returns here.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(input)
      navigate(paths.search(input.trim()), { replace: true })
    }, DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [input])

  const results = useMemo(() => (entries ? searchLibrary(entries, query) : []), [entries, query])
  const total = results.reduce((n, r) => n + r.count, 0)
  const q = query.trim()

  function toggle(bookKey) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(bookKey)) next.delete(bookKey)
      else next.add(bookKey)
      return next
    })
  }

  return (
    <div className="page">
      <TopBar title="全文搜索" onBack={() => goBack(paths.library())} />
      <main className="content">
        <input className="search" type="search" autoFocus enterKeyHint="search"
          placeholder="搜索所有书的讲解和章节标题" value={input} onChange={(e) => setInput(e.target.value)} />
        {loading && !entries && (
          <p className="muted center">
            {progress?.total ? `正在建立搜索索引（${progress.done + 1}/${progress.total}）…` : '加载中…'}
          </p>
        )}
        <Status error={error} />

        {entries && q && (
          <p className="muted small">
            {results.length ? `${results.length} 本书中找到 ${total} 处` : '没有找到'}
          </p>
        )}
        {entries && !q && <p className="muted small center spaced">输入关键词，搜索 {entries.length} 本书的讲解正文和章节标题。</p>}

        {results.map(({ book, count, chapters }) => {
          const open = expanded.has(book.bookKey)
          const shown = open ? chapters : chapters.slice(0, CHAPTERS_SHOWN)
          return (
            <section key={book.bookKey}>
              <h2 className="section-title search-book">
                <a href={paths.book(book.dirId)}>《{book.title}》</a>（{count} 处）
              </h2>
              <ul className="list">
                {shown.map((c) => (
                  <li key={c.chapterKey} className="search-chapter">
                    <a className="row-title search-chapter-title" href={paths.reader(book.dirId, c.chapterKey, c.count ? { find: q, n: 0 } : undefined)}>
                      <Highlighted text={c.title} query={q} />
                      {c.partTitle && <span className="muted small"> · {c.partTitle}</span>}
                      {c.count > 0 && <span className="muted small"> · {c.count} 处</span>}
                    </a>
                    {c.snippets.map((s) => (
                      <a key={s.n} className="row search-snippet" href={paths.reader(book.dirId, c.chapterKey, { find: q, n: s.n })}>
                        {s.before}<mark>{s.match}</mark>{s.after}
                      </a>
                    ))}
                    {c.count > c.snippets.length && (
                      <div className="muted small search-more">还有 {c.count - c.snippets.length} 处，进入本章查看</div>
                    )}
                  </li>
                ))}
              </ul>
              {chapters.length > CHAPTERS_SHOWN && (
                <button type="button" className="link small" onClick={() => toggle(book.bookKey)}>
                  {open ? '收起' : `展开全部 ${chapters.length} 章`}
                </button>
              )}
            </section>
          )
        })}
      </main>
    </div>
  )
}
