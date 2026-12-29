import { useRef, useState } from 'react'
import { markEditStore, readingState } from '../data/db.js'
import { backupFileName, buildBackup, parseBackup, planRestore, summarizeBackup } from '../data/backup.js'
import { shareTextFile } from '../data/shareFile.js'
import { useSettings } from '../settingsContext.js'
import { formatDate } from '../util.js'
import { Sheet } from './ui.jsx'

// Settings section: export the phone-only reading state to a file, and merge one back in.
export default function BackupSection() {
  const settings = useSettings()
  const fileInput = useRef(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)
  const [pending, setPending] = useState(null)
  const [withSettings, setWithSettings] = useState(true)

  async function exportBackup() {
    setBusy(true)
    setMessage(null)
    try {
      const state = { ...await readingState.exportAll(), markEdits: await markEditStore.listAll() }
      const backup = buildBackup(state, settings)
      const shared = await shareTextFile(backupFileName(), JSON.stringify(backup))
      if (shared) {
        const { books, chapters, bookmarks, markEdits } = summarizeBackup(backup)
        setMessage({
          text: `已导出：${books} 本书的阅读记录（${chapters} 章进度）、${bookmarks} 条书签`
            + `${markEdits ? `、${markEdits} 条未同步的标记修改` : ''}。请把文件保存到网盘或发给自己。`,
        })
      }
    } catch (e) {
      setMessage({ error: true, text: `导出失败：${e.message}` })
    } finally {
      setBusy(false)
    }
  }

  async function onFileChosen(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setMessage(null)
    try {
      const backup = parseBackup(await file.text())
      setWithSettings(Object.keys(backup.settings).length > 0)
      setPending(backup)
    } catch (err) {
      setMessage({ error: true, text: err.message })
    }
  }

  async function restore() {
    const backup = pending
    setPending(null)
    setBusy(true)
    try {
      const plan = planRestore({ ...await readingState.exportAll(), markEdits: await markEditStore.listAll() }, backup)
      await readingState.importAll(plan)
      await markEditStore.putAll(plan.markEdits)
      if (withSettings && Object.keys(backup.settings).length) settings.update(backup.settings)
      const skipped = plan.skipped.progress + plan.skipped.bookmarks + plan.skipped.markEdits
      const restored = plan.progress.length + plan.lastRead.length + plan.bookmarks.length + plan.markEdits.length
      setMessage({
        text: restored === 0
          ? '手机上的记录已经包含这份备份的内容，没有需要恢复的。'
          : `已恢复：${plan.progress.length} 章进度、${plan.bookmarks.length} 条书签`
            + (plan.markEdits.length ? `、${plan.markEdits.length} 条标记修改` : '')
            + (skipped ? `；${skipped} 条手机上已有或更新，未覆盖` : '') + '。',
      })
    } catch (e) {
      setMessage({ error: true, text: `恢复失败：${e.message}` })
    } finally {
      setBusy(false)
    }
  }

  const summary = pending && summarizeBackup(pending)
  return (
    <>
      <p className="muted small">
        阅读进度、继续阅读、手机上的书签和还没同步到电脑的标记修改只存在这台手机上，卸载 App 或换手机会丢失。定期导出一份备份，需要时再恢复。
        恢复只会合并，不会删除手机上现有的记录；书不在手机上也可以先恢复，书同步回来后自动对上。
      </p>
      <div className="form-actions">
        <button type="button" className="btn" disabled={busy} onClick={exportBackup}>导出备份</button>
        <button type="button" className="btn" disabled={busy} onClick={() => fileInput.current.click()}>从备份恢复</button>
      </div>
      {/* No accept filter, as for the ZIP import: files from chat apps often have no MIME type. */}
      <input ref={fileInput} type="file" hidden onChange={onFileChosen} />
      {message && <p className={`notice${message.error ? ' error' : ''}`}>{message.text}</p>}

      <Sheet open={pending !== null} title="从备份恢复" onClose={() => setPending(null)}>
        {pending && (
          <div className="form">
            <p>
              {pending.exportedAt ? `备份时间：${formatDate(pending.exportedAt)}。` : ''}
              包含 {summary.books} 本书的阅读记录（{summary.chapters} 章进度）、{summary.bookmarks} 条书签
              {summary.markEdits > 0 && `、${summary.markEdits} 条未同步的标记修改`}。
            </p>
            <p className="muted small">较新的进度和标记修改会保留；相同的书签不会重复添加。</p>
            {Object.keys(pending.settings).length > 0 && (
              <label className="check-row">
                <input type="checkbox" checked={withSettings} onChange={(e) => setWithSettings(e.target.checked)} />
                <span>同时恢复显示设置（主题、字号、行距和阅读选项）</span>
              </label>
            )}
            <button type="button" className="btn primary block" onClick={restore}>恢复</button>
          </div>
        )}
      </Sheet>
    </>
  )
}
