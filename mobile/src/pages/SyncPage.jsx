import { useEffect, useMemo, useState } from 'react'
import ImportResult from '../components/ImportResult.jsx'
import { TopBar } from '../components/ui.jsx'
import { bookKey } from '../data/archive.js'
import { libraryIndex, markEditStore } from '../data/db.js'
import { importArchive } from '../data/importer.js'
import { forgetBooks } from '../data/library.js'
import { pendingCounts, pendingDeletes } from '../data/markEdits.js'
import { applyUploadResults, pendingEdits, summarizeUpload } from '../data/markUpload.js'
import { deviceStorage } from '../data/storage.js'
import {
  DEFAULT_PORT, USB_HOST, downloadArchive, fetchComputerBooks, findComputer, loadSyncTarget, parsePairingLink,
  removeDownload, saveSyncTarget, targetFromLink, uploadMarkEdits,
} from '../data/sync.js'
import {
  UNFILED, annotateBooks, collectionOptions, exportIds, filterBooks, initialSelection, loadSelection, saveSelection,
} from '../data/syncSelection.js'
import { scanQrCode } from '../pairing.js'
import { paths } from '../router.js'
import { goBack } from '../util.js'

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

async function localKeys() {
  return (await libraryIndex.listBooks()).map((b) => b.bookKey)
}

/** `autoConnect`: opened by a pairing link (pairing.js), whose target is already saved. */
export default function SyncPage({ autoConnect = false }) {
  const [target, setTarget] = useState(loadSyncTarget)
  const [status, setStatus] = useState(null)
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)
  const [books, setBooks] = useState(null)
  const [selected, setSelected] = useState(() => new Set())
  const [query, setQuery] = useState('')
  const [collection, setCollection] = useState('')
  const [edits, setEdits] = useState([])
  const [upload, setUpload] = useState(null) // summarizeUpload(...) | { unsupported: true }
  const busy = status !== null && !status.done

  useEffect(() => {
    markEditStore.listAll().then(setEdits, () => {})
  }, [])

  const address = target.address ?? ''
  const code = target.code ?? ''
  // A scanned target has the QR code's addresses before one of them has answered.
  const canConnect = Boolean((address || target.hosts?.length) && code)
  const change = (patch) => {
    setTarget((t) => ({ ...t, ...patch }))
    setBooks(null)
  }

  const visible = useMemo(() => (books ? filterBooks(books, { query, collection }) : []), [books, query, collection])
  const collections = useMemo(() => (books ? collectionOptions(books) : []), [books])
  const hasUnfiled = useMemo(() => books?.some((b) => !b.collectionPaths?.some((p) => p.length)), [books])

  async function connect(chooseBooks, to = target) {
    setError(null)
    setResult(null)
    const pairingCode = to.code ?? ''
    saveSyncTarget(to)
    try {
      setStatus({ text: to.hosts?.length ? '正在查找电脑（Wi-Fi 和 USB 数据线）…' : '正在连接电脑…' })
      const found = await findComputer(to, pairingCode)
      // Remember the address that answered: next time it is tried first.
      const connected = { ...to, address: found.address }
      setTarget(connected)
      saveSyncTarget(connected)
      const via = found.address.startsWith(`${USB_HOST}:`) ? '（USB 数据线）' : ''
      if (!chooseBooks) {
        setStatus({ text: `连接成功${via}：电脑上有 ${found.info.books} 本书。`, done: true })
        return
      }
      setStatus({ text: '正在读取电脑上的书目…' })
      const list = annotateBooks(await fetchComputerBooks(found.address, pairingCode), await localKeys())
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

  async function scan() {
    setError(null)
    try {
      const text = await scanQrCode()
      if (text == null) return
      const link = parsePairingLink(text)
      if (!link) throw new Error('这不是电脑端的配对二维码：请扫描电脑上 Phone Sync 页面里的二维码')
      const next = targetFromLink(link)
      setTarget(next)
      setBooks(null)
      await connect(true, next)
    } catch (e) {
      setError(e.message)
    }
  }

  // Opened by a pairing link: connect as if the code had been scanned here.
  useEffect(() => {
    if (!autoConnect) return
    Promise.resolve().then(() => connect(true, loadSyncTarget()))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on opening
  }, [])

  // Upload the phone's mark edits, then download the chosen books (two-way-marks-sync.md §10).
  // An upload that cannot reach the computer stops here, so nothing looks synced that is not;
  // a computer too old to take edits is told about and the download goes on.
  async function sync() {
    setError(null)
    setResult(null)
    setUpload(null)
    const ids = exportIds(books, selected)
    const count = ids ? ids.length : books.length
    saveSelection(books, selected)
    try {
      const pending = pendingEdits(await markEditStore.listAll())
      if (pending.length) {
        setStatus({ text: `正在上传手机上的修改（${pending.length} 条）…` })
        const answered = []
        try {
          const { supported } = await uploadMarkEdits(address, code, pending, async (results) => {
            answered.push(...results)
            const uids = new Set(results.map((r) => r.uid))
            await markEditStore.putAll(applyUploadResults(pending.filter((e) => uids.has(e.uid)), results))
          })
          setUpload(supported ? summarizeUpload(pending, answered) : { unsupported: true })
        } catch (e) {
          if (answered.length) setUpload(summarizeUpload(pending, answered))
          throw new Error(`${e.message}\n修改还在手机上，这次没有下载书，请稍后再同步。`, { cause: e })
        } finally {
          setEdits(await markEditStore.listAll())
        }
      }

      setStatus({ text: `正在下载 ${count} 本书…` })
      const zip = await downloadArchive(address, code, (bytes, total) =>
        setStatus({ text: `正在下载 ${mb(bytes)}${total > 0 ? ` / ${mb(total)}` : ''}` }), ids)
      setStatus({ text: '正在导入…' })
      let imported
      try {
        imported = await importArchive(zip, {
          storage: deviceStorage,
          index: libraryIndex,
          onProgress: (done, total, title) =>
            setStatus({ text: `正在导入（${Math.min(done + 1, total)}/${total}）${title}` }),
        })
        setResult(imported)
      } finally {
        forgetBooks()
        await removeDownload()
      }
      // A book downloaded again has the computer's merge of the acknowledged edits in it.
      for (const b of imported.books.filter((x) => x.status !== 'failed')) {
        await markEditStore.deleteAcked(bookKey(b.title, b.author))
      }
      setEdits(await markEditStore.listAll())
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
          电脑端用 <code>start-prod.cmd -MobileSync</code> 启动，在电脑浏览器里打开 Phone Sync 页面，点“扫码配对”扫描上面的二维码即可；
          也可以手动填写地址和配对码。手机和电脑连同一个 Wi-Fi；Wi-Fi 不通（如公司电脑的防火墙）时，打开手机的 USB 调试并用数据线连接电脑，同样扫码。
          连接后选择要同步的书，按书名和作者更新到手机上；手机上的阅读进度和书签保留，没选的书和手机上多出来的书都不会被删除。
          手机上新加、修改和删除的标记会先上传到电脑，再下载书。
        </p>
        <button type="button" className="btn primary block" disabled={busy} onClick={scan}>扫码配对</button>
        <form className="form" onSubmit={(e) => { e.preventDefault(); connect(true) }}>
          <label>
            <span>电脑地址</span>
            <input className="input" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder={`例如 192.168.1.5:${DEFAULT_PORT}，USB 连接填 ${USB_HOST}:${DEFAULT_PORT}`} value={address}
              disabled={busy} onChange={(e) => change({ address: e.target.value })} />
          </label>
          <label>
            <span>配对码</span>
            <input className="input" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
              placeholder="例如 ABCDE-FGHJK" value={code} disabled={busy}
              onChange={(e) => change({ code: e.target.value })} />
          </label>
          <div className="form-actions">
            <button type="button" className="btn" disabled={busy || !canConnect} onClick={() => connect(false)}>测试连接</button>
            <button type="submit" className={books ? 'btn' : 'btn primary'} disabled={busy || !canConnect}>
              {books ? '刷新书目' : '选择要同步的书'}
            </button>
          </div>
        </form>
        {status && <p className="notice">{status.text}</p>}
        {error && <p className="notice error pre-line">{error}</p>}
        <PendingEdits edits={edits} />
        {upload && <UploadResult upload={upload} />}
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

/** "待上传：新增 2 · 修改 1 · 删除 1", with the deletes listed on request (§8 ②). */
function PendingEdits({ edits }) {
  const counts = pendingCounts(edits)
  const deletes = pendingDeletes(edits)
  const total = counts.create + counts.update + counts.delete
  if (!total) return null
  const parts = [
    counts.create && `新增 ${counts.create}`, counts.update && `修改 ${counts.update}`,
    counts.delete && `删除 ${counts.delete}`,
  ].filter(Boolean)
  return (
    <section className="notice">
      <div>手机上的标记修改，同步时先上传到电脑：<strong>待上传：{parts.join(' · ')}</strong></div>
      {deletes.length > 0 && (
        <details className="small">
          <summary>要删除的 {deletes.length} 条</summary>
          <ul className="result-list">
            {deletes.map((m) => <li key={m.uid}>《{m.edit.bookTitle}》{m.quote}</li>)}
          </ul>
          <div className="muted">不想删的，可以在“笔记 › 标记”下方的“已删除（待上传）”里恢复。</div>
        </details>
      )}
    </section>
  )
}

const UPLOAD_LABEL = { merged: '合并冲突', kept: '未删除', restored: '已恢复', failed: '失败' }

/** The upload part of the sync result (§9.1). */
function UploadResult({ upload }) {
  if (upload.unsupported) {
    return (
      <p className="notice">
        电脑端版本不支持接收手机上的修改，请更新电脑端（<code>start-prod.cmd -MobileSync -Rebuild</code>）。
        手机上的修改已保留，下次同步时再上传。
      </p>
    )
  }
  const parts = [
    `已上传 ${upload.uploaded} 条`, upload.merged && `合并冲突 ${upload.merged} 条`,
    upload.kept && `未删除 ${upload.kept} 条`, upload.restored && `已恢复 ${upload.restored} 条`,
    upload.failed && `失败 ${upload.failed} 条`,
  ].filter(Boolean)
  return (
    <section className="notice">
      <div className="notice-head"><strong>上传修改</strong></div>
      <div className="muted small">{parts.join(' · ')}</div>
      {upload.listed.length > 0 && (
        <ul className="result-list">
          {upload.listed.map((r) => (
            <li key={r.uid}>
              <span className={`tag ${r.status === 'failed' ? 'failed' : 'updated'}`}>{UPLOAD_LABEL[r.status] ?? r.status}</span>
              {' '}{r.quote || r.uid}
              {r.message && <div className="muted small">{r.message}</div>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}