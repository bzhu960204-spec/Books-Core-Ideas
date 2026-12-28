import { useMemo } from 'react'
import { BookRow, FolderRow } from '../components/rows.jsx'
import { Status, TopBar } from '../components/ui.jsx'
import { libraryIndex } from '../data/db.js'
import { buildCollectionTree, countBooks, findFolder } from '../data/library.js'
import { paths } from '../router.js'
import { goBack, useAsync } from '../util.js'

export default function FolderPage({ path }) {
  const { data: books, error, loading } = useAsync(() => libraryIndex.listBooks(), [])
  const folder = useMemo(() => (books ? findFolder(buildCollectionTree(books).root, path) : null), [books, path])

  return (
    <div className="page">
      <TopBar
        title={path.at(-1) ?? '书单'}
        subtitle={path.length > 1 ? path.slice(0, -1).join(' / ') : null}
        onBack={() => goBack(paths.library('folders'))}
      />
      <main className="content">
        <Status loading={loading} error={error} />
        {books && !folder && <p className="muted center">这个书单已经没有书了。</p>}
        {folder && (
          <ul className="list">
            {folder.folders.map((f) => <FolderRow key={f.name} folder={f} count={countBooks(f)} />)}
            {folder.books.map((b) => <BookRow key={b.bookKey} book={b} />)}
          </ul>
        )}
      </main>
    </div>
  )
}
