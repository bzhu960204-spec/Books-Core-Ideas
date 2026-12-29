// The pieces of editing marks on the phone (two-way-marks-sync.md §8, §9.1) that pages show:
// the note form, the "not synced" tag and the list of deletes waiting to be uploaded. The
// editing itself is useMarkEditing.jsx.
import { useState } from 'react'
import { editableNoteText, plainText } from '../data/notes.js'

/** A mark's note in a plain text box; Markdown is kept as typed. */
export function NoteForm({ mark, error, onSave }) {
  const [text, setText] = useState(() => editableNoteText(mark.note))
  const [busy, setBusy] = useState(false)
  return (
    <form onSubmit={async (e) => {
      e.preventDefault()
      setBusy(true)
      await onSave(text)
      setBusy(false)
    }}>
      <blockquote className="mark-quote small clamp3">{mark.quote}</blockquote>
      <textarea className="input note-input" rows={6} autoFocus placeholder="写点什么（支持 Markdown）"
        aria-label="笔记" value={text} onChange={(e) => setText(e.target.value)} />
      {error && <p className="notice error small">保存失败：{error}</p>}
      <button type="submit" className="btn primary block spaced" disabled={busy}>保存</button>
    </form>
  )
}

/** "未同步" for a mark with a pending edit, or why its last upload failed. */
export function SyncTag({ mark }) {
  const edit = mark.edit
  if (!edit || edit.state !== 'pending') return null
  const failed = edit.result?.status === 'failed'
  return (
    <span className={`tag sync-tag${failed ? ' failed' : ''}`} title={failed ? edit.result.message : '还没有同步到电脑'}>
      {failed ? `上传失败：${edit.result.message ?? ''}` : '未同步'}
    </span>
  )
}

/** The marks deleted on the phone and not uploaded yet, each restorable (§8 ②). */
export function DeletedMarks({ marks, showBook, onRestore }) {
  if (!marks.length) return null
  return (
    <section className="deleted-marks">
      <h2 className="section-title">已删除（待上传）（{marks.length}）</h2>
      <p className="muted small">同步前可以恢复；同步后在电脑上的“最近删除”里仍可恢复 30 天。</p>
      <ul className="list">
        {marks.map((m) => (
          <li key={m.uid} className="row-with-action">
            <div className="row grow note-row dim">
              <div className="mark-quote clamp3">{m.quote}</div>
              {m.note && <div className="small clamp mark-note">📝 {plainText(m.note)}</div>}
              <div className="muted small">{[showBook && `《${m.edit.bookTitle}》`, m.chapterTitle].filter(Boolean).join(' · ')}</div>
            </div>
            <button type="button" className="btn small-btn" onClick={() => onRestore(m)}>恢复</button>
          </li>
        ))}
      </ul>
    </section>
  )
}
