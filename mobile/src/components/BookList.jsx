import { useState } from 'react'
import { useBackToClose } from '../backButton.js'
import { deleteBooks } from '../data/library.js'
import { formatSize } from '../util.js'
import { BookRow } from './rows.jsx'
import { ConfirmSheet } from './ui.jsx'

/**
 * A list of books that can be selected and deleted together: "选择" (or a long press on a
 * book) starts selecting; select all / none apply to the books shown. `onDeleted` reloads.
 */
export default function BookList({ books, onDeleted, showSize = false }) {
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState(() => new Set())
  const [confirming, setConfirming] = useState(false)
  const [purgeReading, setPurgeReading] = useState(false)
  const [progress, setProgress] = useState(null)
  const [result, setResult] = useState(null)

  // Only books still shown count: a search or filter can hide some of the selected ones.
  const chosen = books.filter((b) => selected.has(b.bookKey))
  const bytes = chosen.reduce((n, b) => n + (b.sizeBytes ?? 0), 0)

  const exit = () => {
    setSelecting(false)
    setSelected(new Set())
  }
  useBackToClose(selecting && !confirming && !progress, exit)

  function start(book) {
    setResult(null)
    setSelecting(true)
    setSelected(new Set(book ? [book.bookKey] : []))
  }

  function toggle(book) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(book.bookKey)) next.delete(book.bookKey)
      else next.add(book.bookKey)
      return next
    })
  }

  async function remove() {
    setConfirming(false)
    setProgress({ done: 0, total: chosen.length, title: '' })
    const outcome = await deleteBooks(chosen, {
      purgeReading,
      onProgress: (done, total, title) => setProgress({ done, total, title }),
    })
    setProgress(null)
    setPurgeReading(false)
    exit()
    setResult({
      error: outcome.failed.length > 0,
      text: `已删除 ${outcome.deleted} 本${outcome.bytes ? `，释放 ${formatSize(outcome.bytes)}` : ''}。`
        + (outcome.failed.length ? `删除失败：${outcome.failed.join('、')}` : ''),
    })
    onDeleted()
  }

  return (
    <>
      {selecting ? (
        <div className="select-bar" role="toolbar" aria-label="选择书">
          <span className="grow">已选 {chosen.length} 本</span>
          <button type="button" className="link" onClick={() => setSelected(new Set(books.map((b) => b.bookKey)))}>全选</button>
          <button type="button" className="link" onClick={() => setSelected(new Set())}>全不选</button>
          <button type="button" className="link" onClick={exit}>完成</button>
        </div>
      ) : (
        books.length > 0 && !progress && (
          <div className="list-tools">
            <button type="button" className="link small" onClick={() => start(null)}>选择</button>
          </div>
        )
      )}
      {progress && (
        <p className="notice">正在删除（{Math.min(progress.done + 1, progress.total)}/{progress.total}）{progress.title}</p>
      )}
      {result && <p className={`notice${result.error ? ' error' : ''}`}>{result.text}</p>}

      <ul className="list">
        {books.map((b) => (
          <BookRow key={b.bookKey} book={b} showSize={showSize} selecting={selecting}
            selected={selected.has(b.bookKey)} onToggle={toggle} onLongPress={() => start(b)} />
        ))}
      </ul>

      {selecting && (
        <div className="sync-footer">
          <button type="button" className="btn danger-solid block" disabled={!chosen.length} onClick={() => setConfirming(true)}>
            删除 {chosen.length} 本{bytes ? `（释放 ${formatSize(bytes)}）` : ''}
          </button>
        </div>
      )}

      <ConfirmSheet open={confirming} title="从手机删除" danger confirmLabel={`删除 ${chosen.length} 本`}
        message={`从手机上删除 ${chosen.length} 本书${bytes ? `，释放 ${formatSize(bytes)}` : ''}？\n电脑上的书不受影响，以后可以再同步回来；下次同步时它们默认不再勾选。`}
        onConfirm={remove} onCancel={() => setConfirming(false)}>
        <label className="check-row">
          <input type="checkbox" checked={purgeReading} onChange={(e) => setPurgeReading(e.target.checked)} />
          <span>同时删除这些书的阅读进度和书签（不勾选则保留，书同步回来后可以接着读）</span>
        </label>
      </ConfirmSheet>
    </>
  )
}
