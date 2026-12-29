import { useState } from 'react'

const STATUS_LABEL = { added: '新增', updated: '已更新', unchanged: '无变化', failed: '失败' }
// Failures first (they need attention), then what changed; unchanged books are folded away.
const ORDER = { failed: 0, added: 1, updated: 2, unchanged: 3 }

export default function ImportResult({ result, onClose }) {
  const [showUnchanged, setShowUnchanged] = useState(false)
  const books = [...result.books].sort((a, b) => ORDER[a.status] - ORDER[b.status])
  const count = (status) => books.filter((b) => b.status === status).length
  const unchanged = count('unchanged')
  const summary = ['added', 'updated', 'unchanged', 'failed']
    .filter((s) => count(s))
    .map((s) => `${STATUS_LABEL[s]} ${count(s)} 本`)
    .join(' · ')
  const shown = showUnchanged ? books : books.filter((b) => b.status !== 'unchanged')

  return (
    <section className="notice">
      <div className="notice-head">
        <strong>导入完成</strong>
        {onClose && <button type="button" className="link" onClick={onClose}>关闭</button>}
      </div>
      <div className="muted small">{summary}</div>
      <ul className="result-list">
        {shown.map((b, i) => (
          <li key={i}>
            <span className={`tag ${b.status}`}>{STATUS_LABEL[b.status]}</span> {b.title}
            {b.status === 'updated' && b.changes?.length > 0 && <div className="small result-changes">{b.changes.join(' · ')}</div>}
            {b.message && <div className="muted small">{b.message}</div>}
          </li>
        ))}
      </ul>
      {unchanged > 0 && (
        <button type="button" className="link small" onClick={() => setShowUnchanged((v) => !v)}>
          {showUnchanged ? '收起无变化的书' : `另有 ${unchanged} 本无变化，点此展开`}
        </button>
      )}
    </section>
  )
}
