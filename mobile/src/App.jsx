import { useLayoutEffect } from 'react'
import BookPage from './pages/BookPage.jsx'
import FolderPage from './pages/FolderPage.jsx'
import LibraryPage from './pages/LibraryPage.jsx'
import NotesPage from './pages/NotesPage.jsx'
import ReaderPage from './pages/ReaderPage.jsx'
import SearchPage from './pages/SearchPage.jsx'
import SettingsPage from './pages/SettingsPage.jsx'
import SyncPage from './pages/SyncPage.jsx'
import { useRoute } from './router.js'
import SettingsProvider from './SettingsProvider.jsx'

function Routes() {
  const route = useRoute()

  // Each page starts at the top; the reader restores its own position.
  useLayoutEffect(() => {
    if (route.name !== 'reader') window.scrollTo(0, 0)
  }, [route])

  switch (route.name) {
    case 'folder': return <FolderPage path={route.path} />
    case 'book': return <BookPage dirId={route.dirId} tab={route.tab} />
    case 'reader': return <ReaderPage dirId={route.dirId} chapterKey={route.chapterKey} params={route.params} />
    case 'notes': return <NotesPage tab={route.tab} />
    case 'search': return <SearchPage query={route.query} />
    case 'settings': return <SettingsPage />
    case 'sync': return <SyncPage key={route.params.link ?? ''} autoConnect={Boolean(route.params.link)} />
    default: return <LibraryPage tab={route.tab} />
  }
}

export default function App() {
  return (
    <SettingsProvider>
      <Routes />
    </SettingsProvider>
  )
}
