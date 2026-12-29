// Editing marks on the phone (doc/mobile-app/two-way-marks-sync.md §8, §9.1): writing a note,
// deleting with a confirmation and 5 seconds to undo, restoring a pending delete. Changes go to
// the pending edits (markEdits.js), never to book.json.
import { useEffect, useRef, useState } from 'react'
import { markEditStore } from '../data/db.js'
import { nextEdit, saveMarkEdit } from '../data/markEdits.js'
import { isHtmlNote } from '../data/notes.js'
import { NoteForm } from './markEditing.jsx'
import { ConfirmSheet, Sheet } from './ui.jsx'

export const UNDO_MS = 5000

const now = () => new Date().toISOString()

/**
 * Note editor, delete confirmation and undo for marks. `onChanged()` runs after every saved
 * change, `onDeleted(mark)` after a confirmed delete. Returns { edit(mark, where),
 * remove(mark, where), restore(mark), ui } where `ui` is the sheets and the undo bar to render
 * once; `where` is markEdits.js markWhere(...).
 */
export function useMarkEditing({ onChanged, onDeleted, store = markEditStore }) {
  const [editing, setEditing] = useState(null) // { mark, where, confirmed }
  const [deleting, setDeleting] = useState(null) // { mark, where }
  const [undo, setUndo] = useState(null) // { uid }
  const [error, setError] = useState(null)
  const undoTimer = useRef(null)
  const changed = useRef({ onChanged, onDeleted })
  useEffect(() => { changed.current = { onChanged, onDeleted } })

  useEffect(() => () => clearTimeout(undoTimer.current), [])

  async function save(action) {
    try {
      await saveMarkEdit(store, { editedAt: now(), ...action })
      setError(null)
      await changed.current.onChanged?.()
      return true
    } catch (e) {
      setError(e.message || String(e))
      return false
    }
  }

  async function saveNote(text) {
    const { mark, where } = editing
    if (await save({ type: 'update', mark, where, note: text.trim() })) setEditing(null)
  }

  async function confirmDelete() {
    const { mark, where } = deleting
    setDeleting(null)
    // Undo puts back exactly what was there: also a mark created on the phone, whose record
    // the delete removes outright.
    let before
    const action = { type: 'delete', mark, where, editedAt: now() }
    try {
      await store.update(mark.uid, (existing) => {
        before = existing
        return nextEdit(existing, action)
      })
      setError(null)
      await changed.current.onChanged?.()
    } catch (e) {
      setError(e.message || String(e))
      return
    }
    changed.current.onDeleted?.(mark)
    clearTimeout(undoTimer.current)
    setUndo({ uid: mark.uid, before })
    undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS)
  }

  async function undoDelete() {
    const { uid, before } = undo
    clearTimeout(undoTimer.current)
    setUndo(null)
    try {
      await store.update(uid, () => before ?? null)
      await changed.current.onChanged?.()
    } catch (e) {
      setError(e.message || String(e))
    }
  }

  const quote = deleting?.mark.quote ?? ''
  const ui = (
    <>
      <ConfirmSheet open={editing !== null && !editing.confirmed} title="编辑笔记" confirmLabel="继续编辑"
        message="这条笔记带有格式（加粗、列表、链接等），在手机上保存后会变成纯文本，确定修改吗？"
        onConfirm={() => setEditing((e) => ({ ...e, confirmed: true }))} onCancel={() => setEditing(null)} />
      <Sheet open={editing?.confirmed === true} title={editing?.mark.note ? '编辑笔记' : '写笔记'}
        onClose={() => setEditing(null)}>
        {editing?.confirmed && <NoteForm mark={editing.mark} error={error} onSave={saveNote} />}
      </Sheet>
      <ConfirmSheet open={deleting !== null} title="删除这条标记？" danger confirmLabel="删除"
        message={`“${quote.slice(0, 60)}${quote.length > 60 ? '…' : ''}”\n同步后，电脑上会把它放进“最近删除”，30 天内可以恢复。`}
        onConfirm={confirmDelete} onCancel={() => setDeleting(null)} />
      {undo && (
        <div className="toast toast-action" role="status">
          <span>已删除</span>
          <button type="button" className="toast-btn" onClick={undoDelete}>撤销</button>
        </div>
      )}
      {error && !editing && <div className="toast" role="alert">保存失败：{error}</div>}
    </>
  )

  return {
    edit: (mark, where) => {
      setError(null)
      setEditing({ mark, where, confirmed: !isHtmlNote(mark.note) })
    },
    remove: (mark, where) => setDeleting({ mark, where }),
    restore: (mark) => save({ type: 'restore', uid: mark.uid }),
    ui,
  }
}
