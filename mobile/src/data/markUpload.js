// Sending the phone's mark edits to the computer (doc/mobile-app/two-way-marks-sync.md §5.1,
// §10): the request body, what each result does to the stored record, and the summary shown.
// Pure functions; the request itself is sync.js uploadMarkEdits.

/** The computer accepts at most this many edits per request (MarkSyncService.MAX_EDITS). */
export const UPLOAD_BATCH = 500

/** The records still to upload. */
export const pendingEdits = (edits) => edits.filter((e) => e.state === 'pending')

/** One edit as POST /api/mobile-sync/marks takes it. */
export function editPayload(e) {
  return {
    uid: e.uid,
    op: e.op,
    book: { title: e.bookTitle ?? '', author: e.bookAuthor ?? '' },
    chapter: { key: e.chapterKey, title: e.chapterTitle ?? '', partTitle: e.partTitle ?? null },
    anchor: e.anchor ?? null,
    explanationHash: e.explanationHash ?? null,
    note: e.op === 'delete' ? null : (e.note ?? ''),
    baseNote: e.op === 'create' ? null : (e.baseNote ?? ''),
    editedAt: e.editedAt,
  }
}

/** `list` in consecutive slices of at most `size`. */
export function batches(list, size = UPLOAD_BATCH) {
  const out = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

/**
 * The records after the computer answered: a failed edit stays pending (with the reason, for
 * the "上传失败" tag); every other result means the computer has it ('acked', cleared after
 * the book is downloaded again). Records without a result (none sent back) stay as they are.
 */
export function applyUploadResults(edits, results) {
  const byUid = new Map(results.map((r) => [r.uid, r]))
  return edits.map((e) => {
    const r = byUid.get(e.uid)
    if (!r) return e
    const result = { status: r.status, message: r.message ?? null }
    return r.status === 'failed' ? { ...e, result } : { ...e, state: 'acked', result }
  })
}

/**
 * "已上传 N 条 · 合并冲突 M 条 · 未删除 K 条 · 失败 F 条" in numbers, and the edits to list:
 * the conflicts (merged, kept, restored) and the failures, each with its quote and message.
 */
export function summarizeUpload(edits, results) {
  const byUid = new Map(edits.map((e) => [e.uid, e]))
  const count = (status) => results.filter((r) => r.status === status).length
  const listed = results
    .filter((r) => r.status !== 'applied')
    .map((r) => ({
      uid: r.uid, status: r.status, message: r.message ?? '',
      quote: byUid.get(r.uid)?.anchor?.quote ?? '', bookTitle: byUid.get(r.uid)?.bookTitle ?? '',
    }))
  return {
    uploaded: results.length - count('failed'),
    merged: count('merged'),
    kept: count('kept'),
    restored: count('restored'),
    failed: count('failed'),
    listed,
  }
}
