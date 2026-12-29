// Marks edited on the phone (doc/mobile-app/two-way-marks-sync.md §4.3): the pending changes
// to explanation marks, kept apart from book.json (which a sync replaces) and shown on top of
// it. One record per mark uid, saying what the mark should now be:
//   { uid, bookKey, chapterKey, bookTitle, bookAuthor, chapterTitle, partTitle,
//     op: 'create' | 'update' | 'delete', anchor: { quote, prefix, suffix, startOffset, endOffset },
//     note, baseNote, explanationHash, editedAt, state: 'pending' | 'acked', result, prevOp }
// `baseNote` is the note as the computer last gave it (to tell whether it changed it since);
// `prevOp` lets "restore" undo a delete. Pure functions here; the store is db.js markEditStore.

/** A new mark's permanent id. */
export function newUid() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** SHA-256 (hex) of a chapter's explanation exactly as in book.json (§7.4). */
export async function explanationHash(content) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content ?? ''))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

const anchorOf = (m) => ({
  quote: m.quote ?? '', prefix: m.prefix ?? '', suffix: m.suffix ?? '',
  startOffset: m.startOffset ?? null, endOffset: m.endOffset ?? null,
})

const whereOf = (w) => ({
  bookKey: w.bookKey, chapterKey: w.chapterKey, bookTitle: w.bookTitle ?? '', bookAuthor: w.bookAuthor ?? '',
  chapterTitle: w.chapterTitle ?? '', partTitle: w.partTitle ?? null,
})

/** The note the computer has after an acknowledged edit (as far as the phone knows). */
const ackedNote = (e) => (e.op === 'delete' ? e.baseNote : e.note) ?? ''

/**
 * The record after an action on a mark (`existing`: its current record, or undefined), or null
 * when nothing is left to upload. The merge table of §4.3. Actions:
 *   { type: 'create', uid, where, anchor, note, explanationHash, editedAt }
 *   { type: 'update', mark, where, note, editedAt }   mark: as displayed (applyMarkEdits)
 *   { type: 'delete', mark, where, editedAt }
 *   { type: 'restore' }                               undoes a pending delete
 * `where`: { bookKey, chapterKey, bookTitle, bookAuthor, chapterTitle, partTitle }.
 * An acknowledged record starts over, with the computer's note as the base.
 */
export function nextEdit(existing, action) {
  const live = existing?.state === 'pending' ? existing : null
  const acked = existing?.state === 'acked' ? existing : null
  const fresh = (op, fields) => ({
    uid: action.uid ?? action.mark.uid, ...whereOf(action.where), op, state: 'pending', result: null,
    editedAt: action.editedAt, ...fields,
  })

  switch (action.type) {
    case 'create':
      if (existing) throw new Error(`mark ${action.uid} already exists`)
      return fresh('create', {
        anchor: anchorOf(action.anchor), note: action.note ?? '', baseNote: null,
        explanationHash: action.explanationHash ?? null,
      })

    case 'update':
      if (live?.op === 'delete') throw new Error('a deleted mark must be restored before it is edited')
      if (live) return { ...live, note: action.note ?? '', editedAt: action.editedAt }
      return fresh('update', {
        anchor: anchorOf(action.mark), note: action.note ?? '', explanationHash: null,
        baseNote: acked ? ackedNote(acked) : (action.mark.note ?? ''),
      })

    case 'delete':
      if (live?.op === 'create') return null
      if (live?.op === 'delete') return live
      if (live) return { ...live, op: 'delete', prevOp: 'update', editedAt: action.editedAt }
      return fresh('delete', {
        anchor: anchorOf(action.mark), explanationHash: null, prevOp: null,
        note: action.mark.note ?? '', baseNote: acked ? ackedNote(acked) : (action.mark.note ?? ''),
      })

    case 'restore': {
      if (live?.op !== 'delete') return existing ?? null
      if (live.prevOp !== 'update') return null
      const { prevOp: _prevOp, ...rest } = live
      return { ...rest, op: 'update' }
    }

    default:
      throw new Error(`unknown mark action ${action.type}`)
  }
}

/** Where a mark is, as the computer needs it to find the book and chapter (§6). `record`: the library record. */
export function markWhere(record, chapterKey, chapterTitle, partTitle) {
  return {
    bookKey: record.bookKey, chapterKey, bookTitle: record.title ?? '', bookAuthor: record.author ?? '',
    chapterTitle: chapterTitle ?? '', partTitle: partTitle ?? null,
  }
}

/** Applies an action (see nextEdit) to the mark's stored record; `store`: db.js markEditStore. */
export function saveMarkEdit(store, action) {
  return store.update(action.uid ?? action.mark.uid, (existing) => nextEdit(existing, action))
}

/** A mark (as book.json has them) made from a record: one created on, or rebuilt from, the phone. */
function markFromRecord(e) {
  return {
    uid: e.uid, ...e.anchor, note: e.note ?? '', createdAt: e.editedAt, updatedAt: e.editedAt,
    chapterKey: e.chapterKey, chapterTitle: e.chapterTitle, partTitle: e.partTitle,
    source: e.op === 'create' ? 'phone' : undefined, edit: e,
  }
}

/**
 * The marks to show: book.json's `marks` with the `edits` laid over them by uid. A created
 * mark is added at the end; an updated one gets the new note; a deleted one is hidden. An
 * updated mark that book.json no longer has is shown from the record (the computer restores
 * it, §7.2). Every edited mark carries its record as `edit` (for "not synced" labels).
 * Marks without a uid (exported by an older desktop) are read-only and passed through.
 */
export function applyMarkEdits(marks, edits) {
  if (!edits?.length) return marks
  const byUid = new Map(edits.map((e) => [e.uid, e]))
  const result = []
  const seen = new Set()
  for (const m of marks) {
    const e = m.uid ? byUid.get(m.uid) : undefined
    if (m.uid) seen.add(m.uid)
    if (!e) result.push(m)
    else if (e.op === 'update') result.push({ ...m, note: e.note ?? '', updatedAt: e.editedAt, edit: e })
    else if (e.op === 'create') result.push({ ...m, edit: e })
  }
  for (const e of edits) {
    if (!seen.has(e.uid) && e.op !== 'delete') result.push(markFromRecord(e))
  }
  return result
}

/** The deletes not yet uploaded, newest first: the "deleted (to upload)" list, restorable. */
export function pendingDeletes(edits) {
  return edits
    .filter((e) => e.op === 'delete' && e.state === 'pending')
    .sort((a, b) => (b.editedAt ?? '').localeCompare(a.editedAt ?? ''))
    .map(markFromRecord)
}

/** Counts of what a sync would upload, for "新增 2 · 修改 1 · 删除 1". */
export function pendingCounts(edits) {
  const counts = { create: 0, update: 0, delete: 0 }
  for (const e of edits) if (e.state === 'pending') counts[e.op]++
  return counts
}

/**
 * A chapter's marks for the reader: book.json's with the chapter's `edits` laid over them,
 * each with an `id` for locating it: its uid, or its position in book.json without one.
 */
export function chapterMarks(chapter, edits) {
  const marks = (chapter.marks ?? []).map((m, i) => ({ ...m, id: m.uid ?? i, markIndex: i }))
  return applyMarkEdits(marks, edits).map((m) => (m.id === undefined ? { ...m, id: m.uid } : m))
}

/** The mark a reader link (?mark=) names: by uid, or by position for marks without one. */
export function findLinkedMark(marks, ref) {
  const key = String(ref)
  return marks.find((m) => m.uid === key) ?? marks.find((m) => !m.uid && String(m.markIndex) === key)
}
