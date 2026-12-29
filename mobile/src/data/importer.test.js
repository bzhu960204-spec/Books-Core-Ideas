import { readFileSync } from 'node:fs'
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { bookKey } from './archive.js'
import { importArchive } from './importer.js'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 4, 5])

function memoryDeps() {
  const files = new Map()
  const books = new Map()
  const under = (dir) => [...files.keys()].filter((p) => p.startsWith(dir + '/'))
  return {
    files,
    books,
    storage: {
      async writeText(path, text) { files.set(path, text) },
      async readText(path) {
        if (!files.has(path)) throw new Error(`no ${path}`)
        return files.get(path)
      },
      async writeBytes(path, bytes) { files.set(path, bytes) },
      async remove(dir) { under(dir).forEach((p) => files.delete(p)) },
      async rename(from, to) {
        for (const p of under(from)) {
          files.set(to + p.slice(from.length), files.get(p))
          files.delete(p)
        }
      },
    },
    index: {
      async getBook(key) { return books.get(key) },
      async putBook(record) { books.set(record.bookKey, record) },
    },
  }
}

function archive({ formatVersion = 2, books }) {
  const entries = {
    'manifest.json': strToU8(JSON.stringify({
      formatVersion,
      exportedAt: '2026-12-28T12:00:00',
      books: books.map((b, i) => ({ slug: `b${i}`, title: b.book.title, author: b.book.author, path: `books/b${i}/book.json` })),
    })),
  }
  books.forEach((b, i) => {
    entries[`books/b${i}/book.json`] = strToU8(JSON.stringify(b.book))
    for (const [name, data] of Object.entries(b.images ?? {})) entries[`books/b${i}/images/${name}`] = data
  })
  return new Blob([zipSync(entries)])
}

const flatBook = (title, images) => ({
  formatVersion: 2, title, author: 'A', structureType: 'CHAPTERS',
  chapters: [{ title: 'c1', orderIndex: 0, images: images.map((filename, i) => ({ filename, orderIndex: i })) }],
})

describe('importArchive', () => {
  it('imports a ZIP exported by the backend', async () => {
    const deps = memoryDeps()
    const zip = new Blob([readFileSync(new URL('./__fixtures__/backend-export-v2.zip', import.meta.url))])

    const result = await importArchive(zip, deps)

    expect(result.books.map((b) => [b.title, b.status])).toEqual([['原子习惯', 'added'], ['思考，快与慢', 'added']])
    const habits = deps.books.get(bookKey('原子习惯', 'James Clear'))
    expect(habits).toMatchObject({
      chapterCount: 3, imageCount: 1, markCount: 1, explanationCount: 3,
      collectionPaths: [['待读'], ['心理学', '习惯']],
    })
    expect(habits.notes.marks).toHaveLength(1)
    expect(habits.notes.chapterKeys).toHaveLength(3)
    const stored = JSON.parse(deps.files.get(`books/${habits.dirId}/book.json`))
    const image = stored.parts[0].chapters[0].images[0]
    expect(image.localFile).toBe('0.png')
    expect(deps.files.get(`books/${habits.dirId}/images/0.png`)).toBeInstanceOf(Uint8Array)
    expect([...deps.files.keys()].some((p) => p.includes('.tmp'))).toBe(false)
  })

  it('stores images by detected type and reports the ones it skips', async () => {
    const deps = memoryDeps()
    const zip = archive({ books: [{
      book: flatBook('B', ['x.png', 'logo.svg', 'gone.png', '../evil.png']),
      images: { 'x.png': JPEG, 'logo.svg': strToU8('<svg/>') },
    }] })

    const [result] = (await importArchive(zip, deps)).books

    expect(result.status).toBe('added')
    expect(result.message).toContain('logo.svg（不是')
    expect(result.message).toContain('gone.png（归档中没有')
    expect(result.message).toContain('../evil.png（归档中没有')
    const { dirId } = deps.books.get(bookKey('B', 'A'))
    const stored = JSON.parse(deps.files.get(`books/${dirId}/book.json`))
    expect(stored.chapters[0].images).toEqual([{ filename: 'x.png', orderIndex: 0, contentType: 'image/jpeg', localFile: '0.jpg' }])
    // The size counts what was stored: book.json (UTF-8) and the kept image, not the skipped ones.
    const jsonBytes = new TextEncoder().encode(deps.files.get(`books/${dirId}/book.json`)).length
    expect(deps.books.get(bookKey('B', 'A')).sizeBytes).toBe(jsonBytes + JPEG.length)
  })

  it('replaces a book imported again and leaves other books alone', async () => {
    const deps = memoryDeps()
    await importArchive(archive({ books: [
      { book: flatBook('B', ['a.png', 'b.png']), images: { 'a.png': PNG, 'b.png': PNG } },
      { book: flatBook('Other', []) },
    ] }), deps)

    const result = await importArchive(archive({ books: [{ book: flatBook(' b ', ['c.png']), images: { 'c.png': JPEG } }] }), deps)

    expect(result.books[0].status).toBe('updated')
    expect(result.books[0].changes).toEqual(['新增 1 张图片', '删除 2 张图片'])
    const { dirId } = deps.books.get(bookKey('B', 'A'))
    expect([...deps.files.keys()].filter((p) => p.startsWith(`books/${dirId}/images/`))).toEqual([`books/${dirId}/images/0.jpg`])
    expect(deps.books.has(bookKey('Other', 'A'))).toBe(true)
  })

  it('reports a book imported again without changes as unchanged', async () => {
    const deps = memoryDeps()
    const zip = () => archive({ books: [{ book: flatBook('B', ['a.png']), images: { 'a.png': PNG } }] })
    await importArchive(zip(), deps)

    const [again] = (await importArchive(zip(), deps)).books

    expect(again).toMatchObject({ status: 'unchanged', changes: [] })
  })

  it('keeps going when one book fails', async () => {
    const deps = memoryDeps()
    const zip = archive({ books: [{ book: { title: '' } }, { book: flatBook('Good', []) }] })

    const result = await importArchive(zip, deps)

    expect(result.books.map((b) => b.status)).toEqual(['failed', 'added'])
  })

  it('rejects a newer archive format and files that are not ZIPs', async () => {
    const deps = memoryDeps()
    await expect(importArchive(archive({ formatVersion: 3, books: [{ book: flatBook('B', []) }] }), deps))
      .rejects.toThrow('格式版本 3')
    await expect(importArchive(new Blob(['hello']), deps)).rejects.toThrow('不是有效的 ZIP')
    expect(deps.books.size).toBe(0)
  })
})
