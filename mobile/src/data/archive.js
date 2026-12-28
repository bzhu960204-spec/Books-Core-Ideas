// Pure helpers for the migration archive format (doc/migration-feature.md §4).

// The newest archive format this app understands. Newer archives are rejected rather than
// imported with content silently dropped, as the backend does.
export const SUPPORTED_FORMAT_VERSION = 2

const norm = (s) => (s ?? '').trim().toLowerCase()

// A book's identity across exports: database IDs change on every import, so use the same
// normalized (title, author) key as the backend's conflict check.
export function bookKey(title, author) {
  return norm(title) + '\0' + norm(author)
}

export async function bookDirId(key) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return Array.from(new Uint8Array(digest).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('')
}

export function parseManifest(text) {
  if (text === null) throw new Error('归档中没有 manifest.json，不是本项目导出的 ZIP')
  let manifest
  try {
    manifest = JSON.parse(text)
  } catch {
    throw new Error('manifest.json 不是有效的 JSON')
  }
  const version = manifest?.formatVersion
  if (!Number.isInteger(version) || version < 1) throw new Error('manifest.json 缺少格式版本')
  if (version > SUPPORTED_FORMAT_VERSION) {
    throw new Error(`归档格式版本 ${version} 比本 App 支持的 ${SUPPORTED_FORMAT_VERSION} 新，请升级 App`)
  }
  if (!Array.isArray(manifest.books) || manifest.books.length === 0) throw new Error('归档中没有书')
  return manifest
}

// Every chapter of a book in reading order, with its stable key ("part/chapter" order
// indexes, or just the chapter's), which survives re-imports unlike database IDs.
export function chaptersOf(book) {
  const byOrder = (a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)
  if (book.structureType === 'PARTS') {
    return [...(book.parts ?? [])].sort(byOrder).flatMap((part, pi) =>
      [...(part.chapters ?? [])].sort(byOrder).map((chapter, ci) => ({ chapter, part, key: `${pi}/${ci}` })),
    )
  }
  return [...(book.chapters ?? [])].sort(byOrder).map((chapter, ci) => ({ chapter, part: null, key: `${ci}` }))
}

const SIGNATURES = [
  { ext: 'png', type: 'image/png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { ext: 'jpg', type: 'image/jpeg', bytes: [0xff, 0xd8, 0xff] },
  { ext: 'gif', type: 'image/gif', bytes: [0x47, 0x49, 0x46, 0x38] },
]

// Image type from the bytes, never from the archive's file name or content type (as SEC-04).
export function detectImageType(data) {
  for (const sig of SIGNATURES) {
    if (data.length >= sig.bytes.length && sig.bytes.every((b, i) => data[i] === b)) return sig
  }
  const ascii = (from, to) => String.fromCharCode(...data.subarray(from, to))
  if (data.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') {
    return { ext: 'webp', type: 'image/webp' }
  }
  return null
}
