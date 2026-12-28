const STATUS_LABEL = { added: '新增', updated: '已更新', failed: '失败' }

export default function ImportResult({ result, onClose }) {
  return (
    <section className="notice">
      <div className="notice-head">
        <strong>导入完成</strong>
        {onClose && <button type="button" className="link" onClick={onClose}>关闭</button>}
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
  )
}
