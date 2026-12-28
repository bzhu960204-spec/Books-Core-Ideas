// Imports a migration ZIP (doc/migration-feature.md §4) into local storage (plan.md §4.1).
// Each book is written to a temporary directory and swapped in only when complete, so a
// failure never leaves half a book behind; a book already on the phone is replaced.
import { bookDirId, bookKey, chaptersOf, detectImageType, parseManifest } from './archive.js'
import { openZip } from './zipReader.js'

export const BOOKS_DIR = 'books'

function dirOf(path) {
  const i = path.lastIndexOf('/')
  return i < 0 ? '' : path.slice(0, i + 1)
}

function countBook(book) {
  const chapters = chaptersOf(book).map((c) => c.chapter)
  return {
    chapterCount: chapters.length,
    imageCount: chapters.reduce((n, c) => n + (c.images?.length ?? 0), 0),
    markCount: chapters.reduce((n, c) => n + (c.marks?.length ?? 0), 0),
    explanationCount: chapters.filter((c) => c.explanation?.content).length,
  }
}

async function importBook(zip, entry, { storage, index }) {
  const text = await zip.readText(entry.path)
  if (text === null) throw new Error(`归档中缺少 ${entry.path}`)
  const book = JSON.parse(text)
  if (!book.title?.trim()) throw new Error('书名为空')

  const key = bookKey(book.title, book.author)
  const dirId = await bookDirId(key)
  const finalDir = `${BOOKS_DIR}/${dirId}`
  const tmpDir = `${BOOKS_DIR}/${dirId}.tmp`
  const imagesDir = dirOf(entry.path) + 'images/'
  const skipped = []

  await storage.remove(tmpDir)
  try {
    let n = 0
    for (const { chapter } of chaptersOf(book)) {
      const kept = []
      for (const image of chapter.images ?? []) {
        const name = image.filename ?? ''
        // Archive names only locate the entry; stored files get our own names.
        const data = name && !name.includes('/') ? await zip.read(imagesDir + name) : null
        if (data === null) {
          skipped.push(`${name || '(无文件名)'}（归档中没有该文件）`)
          continue
        }
        const type = detectImageType(data)
        if (!type) {
          skipped.push(`${name}（不是 PNG、JPEG、GIF 或 WebP 图片）`)
          continue
        }
        const localFile = `${n++}.${type.ext}`
        await storage.writeBytes(`${tmpDir}/images/${localFile}`, data)
        kept.push({ ...image, contentType: type.type, localFile })
      }
      chapter.images = kept
    }
    await storage.writeText(`${tmpDir}/book.json`, JSON.stringify(book))

    const existing = await index.getBook(key)
    await storage.remove(finalDir)
    await storage.rename(tmpDir, finalDir)
    await index.putBook({
      bookKey: key,
      dirId,
      title: book.title,
      author: book.author ?? '',
      category: book.category ?? '',
      readingStatus: book.readingStatus ?? null,
      collectionPaths: book.collectionPaths ?? [],
      ...countBook(book),
      importedAt: new Date().toISOString(),
    })
    return { status: existing ? 'updated' : 'added', skipped }
  } catch (e) {
    await storage.remove(tmpDir).catch(() => {})
    throw e
  }
}

/**
 * @param {Blob} file the ZIP chosen by the user
 * @param {{storage, index, onProgress?: (done: number, total: number, title: string) => void}} deps
 * @returns {Promise<{exportedAt: string, books: Array<{title, author, status, message?}>}>}
 */
export async function importArchive(file, { storage, index, onProgress }) {
  const zip = await openZip(file)
  const manifest = parseManifest(await zip.readText('manifest.json'))
  const results = []
  for (const [i, entry] of manifest.books.entries()) {
    onProgress?.(i, manifest.books.length, entry.title)
    try {
      const { status, skipped } = await importBook(zip, entry, { storage, index })
      const message = skipped.length ? `跳过 ${skipped.length} 张图片：${skipped.join('；')}` : undefined
      results.push({ title: entry.title, author: entry.author, status, message })
    } catch (e) {
      results.push({ title: entry.title, author: entry.author, status: 'failed', message: e.message })
    }
  }
  onProgress?.(manifest.books.length, manifest.books.length, '')
  return { exportedAt: manifest.exportedAt, books: results }
}
