// Hash routes, so the WebView's history (and Android's back button) follows navigation:
//   #/                         library (shelf)
//   #/folders/<name>/<name>…   a collection folder
//   #/book/<dirId>             a book's table of contents
//   #/book/<dirId>/read/<key>  the reader at a chapter (key = chaptersOf(...).key, encoded)
//   #/settings
//   #/sync                     sync from the computer over the local network
import { useEffect, useState } from 'react'

function parse(hash) {
  const [path, query = ''] = hash.replace(/^#/, '').split('?')
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent)
  const params = Object.fromEntries(new URLSearchParams(query))
  if (parts[0] === 'folders') return { name: 'folder', path: parts.slice(1), params }
  if (parts[0] === 'book' && parts[2] === 'read') return { name: 'reader', dirId: parts[1], chapterKey: parts[3], params }
  if (parts[0] === 'book') return { name: 'book', dirId: parts[1], params }
  if (parts[0] === 'settings') return { name: 'settings', params }
  if (parts[0] === 'sync') return { name: 'sync', params }
  return { name: 'library', tab: params.tab, params }
}

export function useRoute() {
  const [route, setRoute] = useState(() => parse(window.location.hash))
  useEffect(() => {
    const onChange = () => setRoute(parse(window.location.hash))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}

const enc = encodeURIComponent

export const paths = {
  library: (tab) => (tab ? `#/?tab=${tab}` : '#/'),
  folder: (path) => '#/folders/' + path.map(enc).join('/'),
  book: (dirId) => `#/book/${dirId}`,
  reader: (dirId, chapterKey, at) => `#/book/${dirId}/read/${enc(chapterKey)}${at ? `?${new URLSearchParams(at)}` : ''}`,
  settings: () => '#/settings',
  sync: () => '#/sync',
}

export function navigate(hash, { replace = false } = {}) {
  if (replace) window.location.replace(hash)
  else window.location.hash = hash
}
