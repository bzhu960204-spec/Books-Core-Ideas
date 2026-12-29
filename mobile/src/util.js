import { useEffect, useState } from 'react'

/**
 * { data, error, loading } of an async loader, re-run when `deps` change. While a reload
 * runs, the previous data stays available (loading is true).
 */
export function useAsync(load, deps) {
  const key = JSON.stringify(deps)
  const [state, setState] = useState({ key: null, data: undefined, error: null })
  useEffect(() => {
    let live = true
    load().then(
      (data) => live && setState({ key, data, error: null }),
      (error) => live && setState({ key, data: undefined, error }),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const current = state.key === key
  return { data: state.data, error: current ? state.error : null, loading: !current }
}

export const READING_LABEL = { WANT_TO_READ: '想读', READING: '在读', FINISHED: '读完' }

/** "820 KB", "12.3 MB", "1.2 GB". */
export function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

export function formatDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function goBack(fallbackHash) {
  if (window.history.length > 1) window.history.back()
  else window.location.replace(fallbackHash)
}

/** Copies text to the clipboard; resolves false if the WebView allows neither way. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  }
}
