import { useMemo, useState } from 'react'
import ImportResult from '../components/ImportResult.jsx'
import { TopBar } from '../components/ui.jsx'
import { libraryIndex } from '../data/db.js'
import { importArchive } from '../data/importer.js'
import { forgetBooks } from '../data/library.js'
import { deviceStorage } from '../data/storage.js'
import {
  DEFAULT_PORT, downloadArchive, fetchComputerBooks, loadSyncTarget, pingComputer, removeDownload, saveSyncTarget,
} from '../data/sync.js'
import {
  UNFILED, annotateBooks, collectionOptions, exportIds, filterBooks, initialSelection, loadSelection, saveSelection,
} from '../data/syncSelection.js'
import { paths } from '../router.js'
import { goBack } from '../util.js'

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

async function localKeys() {
  return (await libraryIndex.listBooks()).map((b) => b.bookKey)
}

export default function SyncPage() {
  const [target, setTarget] = useState(loadSyncTarget)
  const [status, setStatus] = useState(null)
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)
  const [books, setBooks] = useState(null)
  const [selected, setSelected] = useState(() => new Set())
  const [query, setQuery] = useState('')
  const [collection, setCollection] = useState('')
  const busy = status !== null && !status.done

  const address = target.address ?? ''
  const code = target.code ?? ''
  const change = (patch) => {
    setTarget((t) => ({ ...t, ...patch }))
    setBooks(null)
  }

  const visible = useMemo(() => (books ? filterBooks(books, { query, collection }) : []), [books, query, collection])
  const collections = useMemo(() => (books ? collectionOptions(books) : []), [books])
  const hasUnfiled = useMemo(() => books?.some((b) => !b.collectionPaths?.some((p) => p.length)), [books])

  async function connect(chooseBooks) {
    setError(null)
    setResult(null)
    saveSyncTarget({ address, code })
    try {
      setStatus({ text: '正在连接电脑…' })
      const info = await pingComputer(address, code)
      if (!chooseBooks) {
        setStatus({ text: `连接成功：电脑上有 ${info.books} 本书。`, done: true })
        return
      }
      setStatus({ text: '正在读取电脑上的书目…' })
      const list = annotateBooks(await fetchComputerBooks(address, code), await localKeys())
      setBooks(list)
      setSelected(initialSelection(list, loadSelection()))
      setQuery('')
      setCollection('')
      setStatus(null)
    } catch (e) {
      setStatus(null)
      setError(e.message)
    }
  }

  async function sync() {
    setError(null)
    setResult(null)
    const ids = exportIds(books, selected)
    const count = ids ? ids.length : books.length
    saveSelection(books, selected)
    try {
      setStatus({ text: `正在下载 ${count} 本书…` })
      const zip = await downloadArchive(address, code, (bytes, total) =>
        setStatus({ text: `正在下载 ${mb(bytes)}${total > 0 ? ` / ${mb(total)}` : ''}` }), ids)
      setStatus({ text: '正在导入…' })
      try {
        setResult(await importArchive(zip, {
          storage: deviceStorage,
          index: libraryIndex,
          onProgress: (done, total, title) =>
            setStatus({ text: `正在导入（${Math.min(done + 1, total)}/${total}）${title}` }),
        }))
      } finally {
        forgetBooks()
        await removeDownload()
      }
      const keys = new Set(await localKeys())
      setBooks((list) => list.map((b) => ({ ...b, onPhone: keys.has(b.key) })))
      setStatus({ text: '同步完成。', done: true })
    } catch (e) {
      setStatus(null)
      setError(e.message)
    }
  }

  // The quick actions apply to the books currently shown, so they combine with search and collection.
  function selectVisible(pick) {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const b of visible) {
        if (pick(b)) next.add(b.id)
        else next.delete(b.id)
      }
      return next
    })
  }

  function toggle(id) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div className="page">
      <TopBar title="从电脑同步" onBack={() => goBack(paths.library())} />
      <main className="content">
        <p className="muted small">
          手机和电脑连同一个 Wi-Fi。电脑端用 <code>start-prod.cmd -MobileSync</code> 启动，控制台会显示“Phone address”和“Pairing code”，填到下面。
          连接后选择要同步的书，按书名和作者更新到手机上；手机上的阅读进度和书签保留，没选的书和手机上多出来的书都不会被删除。
        </p>
        <form className="form" onSubmit={(e) => { e.preventDefault(); connect(true) }}>
          <label>
            <span>电脑地址</span>
            <input className="input" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder={`例如 192.168.1.5:${DEFAULT_PORT}`} value={address} disabled={busy}
              onChange={(e) => change({ address: e.target.value })} />
          </label>
          <label>
            <span>配对码</span>
            <input className="input" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
              placeholder="例如 ABCDE-FGHJK" value={code} disabled={busy}
              onChange={(e) => change({ code: e.target.value })} />
          </label>
          <div className="form-actions">
            <button type="button" className="btn" disabled={busy || !address || !code} onClick={() => connect(false)}>测试连接</button>
            <button type="submit" className={books ? 'btn' : 'btn primary'} disabled={busy || !address || !code}>
              {books ? '刷新书目' : '选择要同步的书'}
            </button>
          </div>
        </form>
        {status && <p className="notice">{status.text}</p>}
        {error && <p className="notice error">{error}</p>}
        {result && <ImportResult result={result} />}

        {books && (
          <section aria-label="选择要同步的书">
            <h2 className="section-title">电脑上的书（{books.length}）</h2>
            {books.length > 6 && (
              <input className="search" type="search" placeholder="搜索书名或作者" value={query}
                onChange={(e) => setQuery(e.target.value)} />
            )}
            {(collections.length > 0) && (
              <select className="input sync-collection" value={collection} aria-label="按书单筛选"
                onChange={(e) => setCollection(e.target.value)}>
                <option value="">全部书单</option>
                {collections.map((c) => <option key={c} value={c}>{c}</option>)}
                {hasUnfiled && <option value={UNFILED}>未归入书单</option>}
              </select>
            )}
            <div className="chips wrap">
              <button type="button" className="chip" disabled={busy} onClick={() => selectVisible(() => true)}>全选</button>
              <button type="button" className="chip" disabled={busy} onClick={() => selectVisible(() => false)}>全不选</button>
              <button type="button" className="chip" disabled={busy} onClick={() => selectVisible((b) => !b.onPhone)}>只选新书</button>
            </div>
            <ul className="list">
              {visible.map((b) => (
                <li key={b.id}>
                  <label className="row check-row">
                    <input type="checkbox" checked={selected.has(b.id)} disabled={busy} onChange={() => toggle(b.id)} />
                    <span className="grow">
                      <span className="row-title">{b.title}</span>
                      {b.author && <span className="muted small"> · {b.author}</span>}
                    </span>
                    <span className={b.onPhone ? 'tag' : 'tag added'}>{b.onPhone ? '手机上已有' : '新书'}</span>
                  </label>
                </li>
              ))}
            </ul>
            {visible.length === 0 && <p className="muted center">没有符合条件的书</p>}
            <div className="sync-footer">
              <button type="button" className="btn primary block" disabled={busy || selected.size === 0} onClick={sync}>
                同步选中的 {selected.size} 本
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}
