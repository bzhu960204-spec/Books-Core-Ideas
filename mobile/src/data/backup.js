// Backup of the phone-only reading state (plan.md §5): progress, last read chapter, phone
// bookmarks, display settings and, since version 2, the mark edits not yet folded into a
// downloaded book (two-way-marks-sync.md §11). Keyed by bookKey + chapterKey (edits by uid)
// like the state itself, so a backup restores onto a fresh install once the books are synced
// again, in any order.

export const BACKUP_APP = 'bci-reader'
export const BACKUP_VERSION = 2

const SETTING_KEYS = ['theme', 'fontScale', 'lineHeight', 'readerFont', 'paragraphGap', 'pageMargin', 'keepAwake', 'immersive', 'swipeChapters']
const EDIT_KEYS = ['uid', 'bookKey', 'chapterKey', 'bookTitle', 'bookAuthor', 'chapterTitle', 'partTitle', 'op',
  'anchor', 'note', 'baseNote', 'explanationHash', 'editedAt', 'state', 'result', 'prevOp']
const EDIT_OPS = ['create', 'update', 'delete']
const EDIT_STATES = ['pending', 'acked']

const isText = (v) => typeof v === 'string'
const isRatio = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1
const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj?.[k] !== undefined).map((k) => [k, obj[k]]))

export function backupFileName(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `bci-reader-backup-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
    + `-${pad(date.getHours())}${pad(date.getMinutes())}.json`
}

/**
 * The backup document for the reading state from readingState.exportAll(), the mark edits
 * (markEditStore.listAll()) and the settings.
 */
export function buildBackup({ progress, lastRead, bookmarks, markEdits = [] }, settings, now = new Date()) {
  return {
    app: BACKUP_APP,
    backupVersion: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    progress: progress.map((p) => pick(p, ['bookKey', 'chapterKey', 'scrollRatio', 'updatedAt'])),
    lastRead: lastRead.map((r) => pick(r, ['bookKey', 'chapterKey', 'chapterTitle', 'scrollRatio', 'updatedAt'])),
    bookmarks: bookmarks.map((b) => pick(b, ['bookKey', 'chapterKey', 'chapterTitle', 'scrollRatio', 'excerpt', 'note', 'createdAt'])),
    markEdits: markEdits.filter(validEdit).map((e) => pick(e, EDIT_KEYS)),
    settings: pick(settings, SETTING_KEYS),
  }
}

const isAnchor = (a) => isText(a?.quote) && a.quote.trim() !== ''

function validEdit(e) {
  return isText(e?.uid) && isText(e.bookKey) && isText(e.chapterKey) && EDIT_OPS.includes(e.op)
    && EDIT_STATES.includes(e.state) && isText(e.editedAt) && isAnchor(e.anchor)
}

/**
 * The backup in `text`, with malformed entries dropped; throws a readable error when the file
 * is not a backup of this app or comes from a newer version.
 */
export function parseBackup(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('这个文件不是有效的备份（不是 JSON）')
  }
  if (data?.app !== BACKUP_APP) throw new Error('这个文件不是本 App 的阅读数据备份')
  if (!Number.isInteger(data.backupVersion) || data.backupVersion > BACKUP_VERSION) {
    throw new Error('备份来自更新版本的 App，请先升级 App')
  }
  const list = (v) => (Array.isArray(v) ? v : [])
  const located = (e) => isText(e?.bookKey) && isText(e?.chapterKey)
  return {
    exportedAt: isText(data.exportedAt) ? data.exportedAt : null,
    progress: list(data.progress).filter((p) => located(p) && isRatio(p.scrollRatio) && isText(p.updatedAt))
      .map((p) => pick(p, ['bookKey', 'chapterKey', 'scrollRatio', 'updatedAt'])),
    lastRead: list(data.lastRead).filter((r) => located(r) && isText(r.updatedAt))
      .map((r) => ({
        ...pick(r, ['bookKey', 'chapterKey', 'updatedAt']),
        chapterTitle: isText(r.chapterTitle) ? r.chapterTitle : '',
        scrollRatio: isRatio(r.scrollRatio) ? r.scrollRatio : 0,
      })),
    bookmarks: list(data.bookmarks).filter((b) => located(b) && isRatio(b.scrollRatio) && isText(b.createdAt))
      .map((b) => ({
        ...pick(b, ['bookKey', 'chapterKey', 'scrollRatio', 'createdAt']),
        chapterTitle: isText(b.chapterTitle) ? b.chapterTitle : '',
        note: isText(b.note) ? b.note : '',
        excerpt: isText(b.excerpt) ? b.excerpt : '',
      })),
    // Version 1 backups have none.
    markEdits: list(data.markEdits).filter(validEdit).map((e) => ({
      ...pick(e, EDIT_KEYS),
      anchor: pick(e.anchor, ['quote', 'prefix', 'suffix', 'startOffset', 'endOffset']),
    })),
    settings: validSettings(data.settings),
  }
}

function validSettings(s) {
  const out = {}
  if (isText(s?.theme)) out.theme = s.theme
  if (typeof s?.fontScale === 'number' && s.fontScale >= 0.5 && s.fontScale <= 3) out.fontScale = s.fontScale
  if (typeof s?.lineHeight === 'number' && s.lineHeight >= 1 && s.lineHeight <= 3) out.lineHeight = s.lineHeight
  if (isText(s?.readerFont)) out.readerFont = s.readerFont
  if (typeof s?.paragraphGap === 'number' && s.paragraphGap >= 0 && s.paragraphGap <= 3) out.paragraphGap = s.paragraphGap
  if (typeof s?.pageMargin === 'number' && s.pageMargin >= 0 && s.pageMargin <= 64) out.pageMargin = s.pageMargin
  if (typeof s?.keepAwake === 'boolean') out.keepAwake = s.keepAwake
  if (typeof s?.immersive === 'boolean') out.immersive = s.immersive
  if (typeof s?.swipeChapters === 'boolean') out.swipeChapters = s.swipeChapters
  return out
}

/** Counts for the confirmation before restoring. */
export function summarizeBackup(backup) {
  const books = new Set([...backup.progress, ...backup.lastRead, ...backup.bookmarks].map((e) => e.bookKey))
  return {
    books: books.size, chapters: backup.progress.length, bookmarks: backup.bookmarks.length,
    markEdits: (backup.markEdits ?? []).length,
  }
}

const bookmarkKey = (b) => `${b.bookKey}\0${b.chapterKey}\0${b.createdAt}`

/**
 * What restoring `backup` onto the `current` state writes. Nothing is deleted: progress and
 * last-read entries are taken from the backup only when newer than the phone's, bookmarks
 * are added unless the phone already has the same one, and a mark edit is taken when the
 * phone has none for that mark or an older one (by editedAt).
 */
export function planRestore(current, backup) {
  const newer = (existing, incoming) => !existing || incoming.updatedAt > (existing.updatedAt ?? '')
  const progressNow = new Map(current.progress.map((p) => [`${p.bookKey}\0${p.chapterKey}`, p]))
  const lastReadNow = new Map(current.lastRead.map((r) => [r.bookKey, r]))
  const seen = new Set(current.bookmarks.map(bookmarkKey))
  const editsNow = new Map((current.markEdits ?? []).map((e) => [e.uid, e]))

  const progress = backup.progress.filter((p) => newer(progressNow.get(`${p.bookKey}\0${p.chapterKey}`), p))
  const lastRead = backup.lastRead.filter((r) => newer(lastReadNow.get(r.bookKey), r))
  const bookmarks = []
  for (const b of backup.bookmarks) {
    const key = bookmarkKey(b)
    if (seen.has(key)) continue
    seen.add(key)
    bookmarks.push(b)
  }
  const backupEdits = backup.markEdits ?? []
  const markEdits = backupEdits.filter((e) => !editsNow.has(e.uid) || e.editedAt > (editsNow.get(e.uid).editedAt ?? ''))
  return {
    progress, lastRead, bookmarks, markEdits,
    skipped: {
      progress: backup.progress.length - progress.length,
      bookmarks: backup.bookmarks.length - bookmarks.length,
      markEdits: backupEdits.length - markEdits.length,
    },
  }
}
