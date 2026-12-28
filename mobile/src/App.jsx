import { useLayoutEffect } from 'react'
import BookPage from './pages/BookPage.jsx'
import FolderPage from './pages/FolderPage.jsx'
import LibraryPage from './pages/LibraryPage.jsx'
import ReaderPage from './pages/ReaderPage.jsx'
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
    case 'book': return <BookPage dirId={route.dirId} />
    case 'reader': return <ReaderPage dirId={route.dirId} chapterKey={route.chapterKey} params={route.params} />
    case 'settings': return <SettingsPage />
    case 'sync': return <SyncPage />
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
