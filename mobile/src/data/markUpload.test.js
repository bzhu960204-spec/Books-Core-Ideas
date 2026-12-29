import { describe, expect, it } from 'vitest'
import { applyUploadResults, batches, editPayload, pendingEdits, summarizeUpload } from './markUpload.js'

const record = (uid, op, extra = {}) => ({
  uid, op, state: 'pending', result: null, bookKey: 'b', chapterKey: '1/0', bookTitle: '书', bookAuthor: '',
  chapterTitle: '章', partTitle: '部', anchor: { quote: `quote ${uid}` }, note: 'n', baseNote: 'b', editedAt: 't', ...extra,
})

describe('editPayload', () => {
  it('sends what the computer needs per operation', () => {
    expect(editPayload(record('c', 'create', { baseNote: null, explanationHash: 'h' }))).toMatchObject({
      op: 'create', book: { title: '书', author: '' }, chapter: { key: '1/0', title: '章', partTitle: '部' },
      explanationHash: 'h', note: 'n', baseNote: null,
    })
    expect(editPayload(record('d', 'delete'))).toMatchObject({ op: 'delete', note: null, baseNote: 'b', anchor: { quote: 'quote d' } })
  })
})

describe('pendingEdits, batches', () => {
  it('uploads only pending records, at most 500 per request', () => {
    expect(pendingEdits([record('a', 'update'), record('b', 'update', { state: 'acked' })]).map((e) => e.uid)).toEqual(['a'])
    expect(batches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(batches([])).toEqual([])
  })
})

// §5.1: what each result does on the phone.
describe('applyUploadResults', () => {
  it('acknowledges every result but failed, which stays pending with its reason', () => {
    const edits = ['a', 'm', 'k', 'r', 'f', 'none'].map((uid) => record(uid, 'update'))
    const results = [
      { uid: 'a', status: 'applied' }, { uid: 'm', status: 'merged', message: '两份内容已合并' },
      { uid: 'k', status: 'kept', message: '没有删除' }, { uid: 'r', status: 'restored' },
      { uid: 'f', status: 'failed', message: '电脑上没有这本书' },
    ]
    const after = new Map(applyUploadResults(edits, results).map((e) => [e.uid, e]))

    for (const uid of ['a', 'm', 'k', 'r']) expect(after.get(uid).state).toBe('acked')
    expect(after.get('m').result).toEqual({ status: 'merged', message: '两份内容已合并' })
    expect(after.get('f')).toMatchObject({ state: 'pending', result: { status: 'failed', message: '电脑上没有这本书' } })
    expect(after.get('none')).toBe(edits[5])
  })
})

describe('summarizeUpload', () => {
  it('counts the outcomes and lists everything but plain successes', () => {
    const edits = ['a', 'm', 'k', 'f'].map((uid) => record(uid, 'update'))
    const summary = summarizeUpload(edits, [
      { uid: 'a', status: 'applied' }, { uid: 'm', status: 'merged', message: 'm' },
      { uid: 'k', status: 'kept', message: 'k' }, { uid: 'f', status: 'failed', message: 'f' },
    ])
    expect(summary).toMatchObject({ uploaded: 3, merged: 1, kept: 1, restored: 0, failed: 1 })
    expect(summary.listed.map((l) => [l.status, l.quote, l.message])).toEqual([
      ['merged', 'quote m', 'm'], ['kept', 'quote k', 'k'], ['failed', 'quote f', 'f'],
    ])
  })
})
