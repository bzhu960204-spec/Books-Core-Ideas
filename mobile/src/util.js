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
