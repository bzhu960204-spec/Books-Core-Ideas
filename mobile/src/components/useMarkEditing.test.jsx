// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { nextEdit } from '../data/markEdits.js'
import { UNDO_MS, useMarkEditing } from './useMarkEditing.jsx'

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
})

// An in-memory markEditStore.
function memoryStore() {
  const records = new Map()
  return {
    records,
    async update(uid, change) {
      const next = change(records.get(uid))
      if (next) records.set(uid, next)
      else records.delete(uid)
      return next ?? null
    },
  }
}

const where = { bookKey: 'b', chapterKey: '0', bookTitle: 'T', bookAuthor: '', chapterTitle: 'C', partTitle: null }
const mark = { uid: 'u1', quote: '习惯是复利的结果', note: '电脑上的笔记' }

let root
let container
// The hook's last result, for the tests to call.
const editing = {}

function Harness({ store, onChanged, onDeleted }) {
  const value = useMarkEditing({ store, onChanged, onDeleted })
  useEffect(() => { Object.assign(editing, value) })
  return value.ui
}

async function render(props) {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(<Harness {...props} />))
}

const button = (label) => [...document.body.querySelectorAll('button')].find((b) => b.textContent === label)
const click = (label) => act(async () => button(label).click())

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

describe('useMarkEditing', () => {
  it('deletes after confirming, and undoes the delete from the bar', async () => {
    const store = memoryStore()
    const onChanged = vi.fn()
    await render({ store, onChanged })

    await act(async () => editing.remove(mark, where))
    expect(document.body.textContent).toContain('删除这条标记？')
    expect(document.body.textContent).toContain('“习惯是复利的结果”')
    await click('删除')

    expect(store.records.get('u1')).toMatchObject({ op: 'delete', baseNote: '电脑上的笔记', state: 'pending' })
    expect(button('撤销')).toBeTruthy()
    await click('撤销')

    expect(store.records.has('u1')).toBe(false)
    expect(button('撤销')).toBeUndefined()
    expect(onChanged).toHaveBeenCalledTimes(2)
  })

  it('offers undo for 5 seconds only', async () => {
    vi.useFakeTimers()
    await render({ store: memoryStore() })
    await act(async () => editing.remove(mark, where))
    await click('删除')
    expect(button('撤销')).toBeTruthy()

    await act(async () => vi.advanceTimersByTime(UNDO_MS + 1))

    expect(button('撤销')).toBeUndefined()
  })

  it('cancelling the confirmation deletes nothing', async () => {
    const store = memoryStore()
    await render({ store })
    await act(async () => editing.remove(mark, where))
    await click('取消')
    expect(store.records.size).toBe(0)
  })

  it('saves an edited note as typed (Markdown), trimmed', async () => {
    const store = memoryStore()
    await render({ store })
    await act(async () => editing.edit(mark, where))
    const box = document.body.querySelector('textarea')
    expect(box.value).toBe('电脑上的笔记')

    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
      set.call(box, '  **重点**\n第二行  ')
      box.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click('保存')

    expect(store.records.get('u1')).toMatchObject({ op: 'update', note: '**重点**\n第二行', baseNote: '电脑上的笔记' })
    expect(document.body.querySelector('textarea')).toBeNull()
  })

  it('warns before editing an HTML note, which becomes plain text', async () => {
    await render({ store: memoryStore() })
    await act(async () => editing.edit({ ...mark, note: '<p><strong>粗体</strong> 和 <em>斜体</em></p><p>二</p>' }, where))
    expect(document.body.textContent).toContain('保存后会变成纯文本')
    expect(document.body.querySelector('textarea')).toBeNull()

    await click('继续编辑')

    expect(document.body.querySelector('textarea').value).toBe('粗体 和 斜体\n\n二')
  })

  it('restores a pending delete', async () => {
    const store = memoryStore()
    store.records.set('u1', nextEdit(undefined, { type: 'delete', mark, where, editedAt: 't' }))
    await render({ store })
    await act(async () => editing.restore(mark))
    expect(store.records.has('u1')).toBe(false)
  })

  it('undoes deleting a mark created on the phone, and tells the page it was deleted', async () => {
    const store = memoryStore()
    const created = nextEdit(undefined, {
      type: 'create', uid: 'n1', where, anchor: { quote: '手机上划的' }, note: '笔记', editedAt: 't',
    })
    store.records.set('n1', created)
    const onDeleted = vi.fn()
    await render({ store, onDeleted })

    await act(async () => editing.remove({ uid: 'n1', quote: '手机上划的', note: '笔记' }, where))
    await click('删除')
    expect(store.records.has('n1')).toBe(false)
    expect(onDeleted).toHaveBeenCalledWith(expect.objectContaining({ uid: 'n1' }))

    await click('撤销')
    expect(store.records.get('n1')).toEqual(created)
  })
})
