import { useRef, useState } from 'react'
import { libraryIndex } from '../data/db.js'
import { importArchive } from '../data/importer.js'
import { forgetBooks } from '../data/library.js'
import { deviceStorage } from '../data/storage.js'

const STATUS_LABEL = { added: '新增', updated: '已更新', failed: '失败' }

// The "导入 ZIP" button plus progress and results. `onImported` runs after every import.
export function useImport(onImported) {
  const [progress, setProgress] = useState(null)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const fileInput = useRef(null)

  async function onFileChosen(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError(null)
    setResult(null)
    setProgress({ done: 0, total: 0, title: '' })
    try {
      setResult(await importArchive(file, {
        storage: deviceStorage,
        index: libraryIndex,
        onProgress: (done, total, title) => setProgress({ done, total, title }),
      }))
    } catch (err) {
      setError(err.message)
    } finally {
      forgetBooks()
      setProgress(null)
      onImported()
    }
  }

  const importing = progress !== null
  const button = (
    <>
      {/* No accept filter: Android maps it to MIME types, and ZIPs received through chat
          apps often have none; the content is validated instead. */}
      <input ref={fileInput} type="file" hidden onChange={onFileChosen} />
      <button type="button" className="btn" disabled={importing} onClick={() => fileInput.current.click()}>
        导入 ZIP
      </button>
    </>
  )

  const panel = (
    <>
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
                {b.message && <div className="muted small">{b.message}</div>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )

  return { button, panel, importing }
}
