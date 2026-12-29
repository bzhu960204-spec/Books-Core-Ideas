import { describe, expect, it } from 'vitest'
import {
  applyMarkEdits, chapterMarks, findLinkedMark, newUid, nextEdit, pendingCounts, pendingDeletes,
} from './markEdits.js'

const where = {
  bookKey: 'b', chapterKey: '0/1', bookTitle: '原子习惯', bookAuthor: 'James Clear', chapterTitle: '第2章', partTitle: '第一部分',
}
const desktopMark = {
  uid: 'u1', quote: '习惯是复利', prefix: 'p', suffix: 's', startOffset: 3, endOffset: 8, note: '<p>电脑</p>',
}
const at = (n) => `2026-12-29T10:0${n}:00Z`
const create = { type: 'create', uid: 'new', where, anchor: { quote: 'q', prefix: '', suffix: '', startOffset: 0, endOffset: 1 }, note: '<p>n</p>', explanationHash: 'h', editedAt: at(1) }
const update = (note, n = 2, mark = desktopMark) => ({ type: 'update', mark, where, note, editedAt: at(n) })
const remove = (n = 3, mark = desktopMark) => ({ type: 'delete', mark, where, editedAt: at(n) })
const restore = { type: 'restore' }
const ack = (e) => ({ ...e, state: 'acked', result: { status: 'applied' } })

// two-way-marks-sync.md §4.3, first table: merging the actions on one mark.
describe('nextEdit', () => {
  it('none + create → create', () => {
    expect(nextEdit(undefined, create)).toMatchObject({
      uid: 'new', op: 'create', state: 'pending', note: '<p>n</p>', baseNote: null, explanationHash: 'h',
      bookKey: 'b', chapterKey: '0/1', bookTitle: '原子习惯', chapterTitle: '第2章', partTitle: '第一部分',
      anchor: { quote: 'q', startOffset: 0 }, editedAt: at(1),
    })
  })

  it('none + edit note → update based on book.json\'s note, with the anchor for a rebuild', () => {
    expect(nextEdit(undefined, update('<p>手机</p>'))).toMatchObject({
      uid: 'u1', op: 'update', note: '<p>手机</p>', baseNote: '<p>电脑</p>',
      anchor: { quote: '习惯是复利', prefix: 'p', suffix: 's', startOffset: 3, endOffset: 8 },
    })
  })

  it('none + delete → delete based on book.json\'s note', () => {
    expect(nextEdit(undefined, remove())).toMatchObject({ op: 'delete', baseNote: '<p>电脑</p>', prevOp: null })
  })

  it('create + edit note → still create, with the new note', () => {
    const created = nextEdit(undefined, create)
    expect(nextEdit(created, update('<p>改</p>', 2, { ...desktopMark, uid: 'new' })))
      .toMatchObject({ op: 'create', note: '<p>改</p>', editedAt: at(2), baseNote: null })
  })

  it('create + delete → nothing to upload', () => {
    expect(nextEdit(nextEdit(undefined, create), remove(2, { uid: 'new' }))).toBeNull()
  })

  it('update + edit note → still update, the base kept', () => {
    const updated = nextEdit(undefined, update('<p>一</p>'))
    expect(nextEdit(updated, update('<p>二</p>', 3, { ...desktopMark, note: '<p>一</p>' })))
      .toMatchObject({ op: 'update', note: '<p>二</p>', baseNote: '<p>电脑</p>' })
  })

  it('update + delete → delete, the base kept', () => {
    const updated = nextEdit(undefined, update('<p>一</p>'))
    expect(nextEdit(updated, remove(3))).toMatchObject({ op: 'delete', baseNote: '<p>电脑</p>', prevOp: 'update' })
  })

  it('delete + restore → back to what it was before the delete', () => {
    expect(nextEdit(nextEdit(undefined, remove()), restore)).toBeNull()
    const updatedThenDeleted = nextEdit(nextEdit(undefined, update('<p>一</p>')), remove(3))
    const restored = nextEdit(updatedThenDeleted, restore)
    expect(restored).toMatchObject({ op: 'update', note: '<p>一</p>', baseNote: '<p>电脑</p>' })
    expect(restored).not.toHaveProperty('prevOp')
  })

  it('a deleted mark is not edited before it is restored; restoring anything else changes nothing', () => {
    expect(() => nextEdit(nextEdit(undefined, remove()), update('x'))).toThrow()
    const updated = nextEdit(undefined, update('<p>一</p>'))
    expect(nextEdit(updated, restore)).toBe(updated)
    expect(nextEdit(undefined, restore)).toBeNull()
  })

  it('an acknowledged record starts over, with its result as the base', () => {
    const ackedUpdate = ack(nextEdit(undefined, update('<p>一</p>')))
    expect(nextEdit(ackedUpdate, update('<p>二</p>', 4, { ...desktopMark, note: '<p>一</p>' })))
      .toMatchObject({ op: 'update', state: 'pending', note: '<p>二</p>', baseNote: '<p>一</p>' })
    expect(nextEdit(ackedUpdate, remove(4))).toMatchObject({ op: 'delete', state: 'pending', baseNote: '<p>一</p>' })

    const ackedCreate = ack(nextEdit(undefined, create))
    const phoneMark = { uid: 'new', quote: 'q', note: '<p>n</p>' }
    expect(nextEdit(ackedCreate, update('<p>m</p>', 4, phoneMark)))
      .toMatchObject({ op: 'update', baseNote: '<p>n</p>', bookKey: 'b', anchor: { quote: 'q' } })
    // Deleting a mark the computer already has must reach the computer.
    expect(nextEdit(ackedCreate, remove(4, phoneMark))).toMatchObject({ op: 'delete', baseNote: '<p>n</p>' })
    expect(() => nextEdit(ackedCreate, create)).toThrow()
  })
})

// §4.3, display rule.
describe('applyMarkEdits', () => {
  const plain = { quote: 'old desktop', note: '' }
  const marks = [desktopMark, { ...desktopMark, uid: 'u2', note: 'two' }, plain]

  it('adds created marks, replaces updated notes and hides deleted marks; marks without uid pass through', () => {
    const edits = [
      nextEdit(undefined, update('<p>手机</p>')),
      nextEdit(undefined, remove(3, marks[1])),
      nextEdit(undefined, create),
    ]
    const shown = applyMarkEdits(marks, edits)

    expect(shown.map((m) => [m.uid, m.note])).toEqual([['u1', '<p>手机</p>'], [undefined, ''], ['new', '<p>n</p>']])
    expect(shown[0]).toMatchObject({ quote: '习惯是复利', updatedAt: at(2), edit: { op: 'update' } })
    expect(shown[1]).toBe(plain)
    expect(shown[2]).toMatchObject({ quote: 'q', source: 'phone', chapterKey: '0/1', createdAt: at(1) })
  })

  it('shows an updated mark that book.json no longer has, from its record', () => {
    const shown = applyMarkEdits([], [nextEdit(undefined, update('<p>手机</p>'))])
    expect(shown).toEqual([expect.objectContaining({ uid: 'u1', quote: '习惯是复利', note: '<p>手机</p>' })])
  })

  it('keeps acknowledged edits on top until the book is downloaded again', () => {
    const shown = applyMarkEdits(marks, [ack(nextEdit(undefined, remove(3, marks[1])))])
    expect(shown.map((m) => m.uid)).toEqual(['u1', undefined])
  })

  it('returns the marks themselves when nothing was edited', () => {
    expect(applyMarkEdits(marks, [])).toBe(marks)
  })
})

describe('pendingDeletes, pendingCounts', () => {
  const edits = [
    nextEdit(undefined, remove(3)),
    ack(nextEdit(undefined, remove(5, { ...desktopMark, uid: 'u9' }))),
    nextEdit(undefined, remove(4, { ...desktopMark, uid: 'u2', quote: 'later' })),
    nextEdit(undefined, create),
    nextEdit(undefined, update('x', 2, { ...desktopMark, uid: 'u3' })),
  ]

  it('lists the pending deletes, newest first, as marks to restore', () => {
    expect(pendingDeletes(edits).map((m) => [m.uid, m.quote])).toEqual([['u2', 'later'], ['u1', '习惯是复利']])
  })

  it('counts what a sync would upload', () => {
    expect(pendingCounts(edits)).toEqual({ create: 1, update: 1, delete: 2 })
  })
})

describe('chapterMarks, findLinkedMark', () => {
  const chapter = { marks: [{ quote: 'no uid' }, desktopMark] }
  const marks = chapterMarks(chapter, [nextEdit(undefined, create)])

  it('ids marks by uid, or by position without one', () => {
    expect(marks.map((m) => m.id)).toEqual([0, 'u1', 'new'])
  })

  it('finds a linked mark by uid, or by position for one without a uid', () => {
    expect(findLinkedMark(marks, 'new').quote).toBe('q')
    expect(findLinkedMark(marks, 'u1').quote).toBe('习惯是复利')
    expect(findLinkedMark(marks, '0').quote).toBe('no uid')
    expect(findLinkedMark(marks, '1')).toBeUndefined()
  })
})

describe('newUid', () => {
  it('makes distinct v4 UUIDs', () => {
    const a = newUid()
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(newUid()).not.toBe(a)
  })
})
