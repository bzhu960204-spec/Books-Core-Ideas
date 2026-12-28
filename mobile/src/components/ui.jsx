import { createPortal } from 'react-dom'
import { useBackToClose } from '../backButton.js'

export function TopBar({ title, subtitle, onBack, actions }) {
  return (
    <header className="topbar">
      {onBack && (
        <button type="button" className="icon-btn" onClick={onBack} aria-label="返回">‹</button>
      )}
      <div className="topbar-title">
        <div className="topbar-main">{title}</div>
        {subtitle && <div className="topbar-sub">{subtitle}</div>}
      </div>
      {actions && <div className="topbar-actions">{actions}</div>}
    </header>
  )
}

// A panel that slides up from the bottom; the back button and the backdrop close it.
export function Sheet({ open, title, onClose, children }) {
  useBackToClose(open, onClose)
  if (!open) return null
  return createPortal(
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <section className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-head">
          <strong>{title}</strong>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        <div className="sheet-body">{children}</div>
      </section>
    </div>,
    document.body,
  )
}

export function Status({ loading, error }) {
  if (error) return <p className="notice error">出错了：{error.message}</p>
  if (loading) return <p className="muted center">加载中…</p>
  return null
}
