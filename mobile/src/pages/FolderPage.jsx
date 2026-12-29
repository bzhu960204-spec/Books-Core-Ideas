import { useCallback, useMemo, useState } from 'react'
import BookList from '../components/BookList.jsx'
import { FolderRow } from '../components/rows.jsx'
import { Status, TopBar } from '../components/ui.jsx'
import { buildCollectionTree, countBooks, findFolder, listBooksWithProgress } from '../data/library.js'
import { loadShelfPrefs, sortBooks } from '../data/shelf.js'
import { paths } from '../router.js'
import { goBack, useAsync } from '../util.js'

export default function FolderPage({ path }) {
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((v) => v + 1), [])
  const { data: books, error, loading } = useAsync(() => listBooksWithProgress(), [version])
  const folder = useMemo(() => (books ? findFolder(buildCollectionTree(books).root, path) : null), [books, path])
  const sort = loadShelfPrefs().sort

  return (
    <div className="page">
      <TopBar
        title={path.at(-1) ?? '书单'}
        subtitle={path.length > 1 ? path.slice(0, -1).join(' / ') : null}
        onBack={() => goBack(paths.library('folders'))}
      />
      <main className="content">
        <Status loading={loading && !books} error={error} />
        {books && !folder && <p className="muted center">这个书单已经没有书了。</p>}
        {folder && (
          <>
            {folder.folders.length > 0 && (
              <ul className="list">
                {folder.folders.map((f) => <FolderRow key={f.name} folder={f} count={countBooks(f)} />)}
              </ul>
            )}
            <BookList books={sortBooks(folder.books, sort)} onDeleted={reload} showSize={sort === 'size'} />
          </>
        )}
      </main>
    </div>
  )
}
