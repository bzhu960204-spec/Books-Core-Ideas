import { useState } from 'react'
import ImportResult from '../components/ImportResult.jsx'
import { TopBar } from '../components/ui.jsx'
import { libraryIndex } from '../data/db.js'
import { importArchive } from '../data/importer.js'
import { forgetBooks } from '../data/library.js'
import { deviceStorage } from '../data/storage.js'
import { DEFAULT_PORT, downloadArchive, loadSyncTarget, pingComputer, removeDownload, saveSyncTarget } from '../data/sync.js'
import { paths } from '../router.js'
import { goBack } from '../util.js'

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

export default function SyncPage() {
  const [target, setTarget] = useState(loadSyncTarget)
  const [status, setStatus] = useState(null)
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)
  const busy = status !== null && !status.done

  const address = target.address ?? ''
  const code = target.code ?? ''
  const change = (patch) => setTarget((t) => ({ ...t, ...patch }))

  async function run(withImport) {
    setError(null)
    setResult(null)
    saveSyncTarget({ address, code })
    try {
      setStatus({ text: '正在连接电脑…' })
      const info = await pingComputer(address, code)
      if (!withImport) {
        setStatus({ text: `连接成功：电脑上有 ${info.books} 本书。`, done: true })
        return
      }
      setStatus({ text: `电脑上有 ${info.books} 本书，正在下载…` })
      const zip = await downloadArchive(address, code, (bytes, total) =>
        setStatus({ text: `正在下载 ${mb(bytes)}${total > 0 ? ` / ${mb(total)}` : ''}` }))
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
      setStatus({ text: '同步完成。', done: true })
    } catch (e) {
      setStatus(null)
      setError(e.message)
    }
  }

  return (
    <div className="page">
      <TopBar title="从电脑同步" onBack={() => goBack(paths.library())} />
      <main className="content">
        <p className="muted small">
          手机和电脑连同一个 Wi-Fi。电脑端用 <code>start-prod.cmd -MobileSync</code> 启动，控制台会显示“Phone address”和“Pairing code”，填到下面。
          同步会下载电脑上的全部书，按书名和作者更新到手机上；手机上的阅读进度和书签保留，手机上多出来的书不会被删除。
        </p>
        <form className="form" onSubmit={(e) => { e.preventDefault(); run(true) }}>
          <label>
            <span>电脑地址</span>
            <input className="input" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder={`例如 192.168.1.5:${DEFAULT_PORT}`} value={address}
              onChange={(e) => change({ address: e.target.value })} />
          </label>
          <label>
            <span>配对码</span>
            <input className="input" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
              placeholder="例如 ABCDE-FGHJK" value={code} onChange={(e) => change({ code: e.target.value })} />
          </label>
          <div className="form-actions">
            <button type="button" className="btn" disabled={busy || !address || !code} onClick={() => run(false)}>测试连接</button>
            <button type="submit" className="btn primary" disabled={busy || !address || !code}>开始同步</button>
          </div>
        </form>
        {status && <p className="notice">{status.text}</p>}
        {error && <p className="notice error">{error}</p>}
        {result && <ImportResult result={result} />}
      </main>
    </div>
  )
}
