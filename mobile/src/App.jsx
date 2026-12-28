import { useCallback, useEffect, useRef, useState } from 'react'
import { libraryIndex } from './data/db.js'
import { importArchive } from './data/importer.js'
import { deviceStorage } from './data/storage.js'

const STATUS_LABEL = { added: '新增', updated: '已更新', failed: '失败' }
const READING_LABEL = { WANT_TO_READ: '想读', READING: '在读', FINISHED: '读完' }

export default function App() {
  const [books, setBooks] = useState(null)
  const [progress, setProgress] = useState(null)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const fileInput = useRef(null)

  const reload = useCallback(() => libraryIndex.listBooks().then(setBooks), [])
  useEffect(() => {
    reload()
  }, [reload])

  async function onFileChosen(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError(null)
    setResult(null)
    setProgress({ done: 0, total: 0, title: '' })
    try {
      const res = await importArchive(file, {
        storage: deviceStorage,
        index: libraryIndex,
        onProgress: (done, total, title) => setProgress({ done, total, title }),
      })
      setResult(res)
    } catch (err) {
      setError(err.message)
    } finally {
      setProgress(null)
      reload()
    }
  }

  const importing = progress !== null

  return (
    <main className="app">
      <header className="toolbar">
        <h1>书库</h1>
        {/* No accept filter: Android maps it to MIME types, and ZIPs received through chat
            apps often have none; the content is validated instead. */}
        <input ref={fileInput} type="file" hidden onChange={onFileChosen} />
        <button type="button" disabled={importing} onClick={() => fileInput.current.click()}>
          导入 ZIP
        </button>
      </header>

      {importing && (
        <p className="notice">
          正在导入{progress.total ? `（${progress.done + 1}/${progress.total}）${progress.title}` : '…'}
        </p>
      )}
      {error && <p className="notice error">导入失败：{error}</p>}
      {result && (
        <section className="notice">
          <div className="notice-head">
            <strong>导入完成</strong>
            <button type="button" className="link" onClick={() => setResult(null)}>关闭</button>
          </div>
          <ul className="result-list">
            {result.books.map((b, i) => (
              <li key={i}>
                <span className={`tag ${b.status}`}>{STATUS_LABEL[b.status]}</span> {b.title}
                {b.message && <div className="meta">{b.message}</div>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {books?.length === 0 && !importing && (
        <p className="empty">
          书库还是空的。在电脑端用 Migrate 导出 ZIP，传到手机上，再点右上角“导入 ZIP”。
        </p>
      )}
      <ul className="book-list">
        {books?.map((b) => (
          <li key={b.bookKey} className="book">
            <div className="book-title">{b.title}</div>
            <div className="meta">
              {[b.author, b.readingStatus && READING_LABEL[b.readingStatus], `${b.chapterCount} 章`,
                b.imageCount ? `${b.imageCount} 图` : null, b.markCount ? `${b.markCount} 标记` : null]
                .filter(Boolean).join(' · ')}
            </div>
          </li>
        ))}
      </ul>
    </main>
  )
}
