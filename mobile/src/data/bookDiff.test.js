import { describe, expect, it } from 'vitest'
import { describeDiff, diffBooks } from './bookDiff.js'

const chapter = (title, extra = {}) => ({ title, ...extra })
const parts = (...ps) => ({ title: 'B', structureType: 'PARTS', parts: ps.map(([title, chapters], i) => ({ title, orderIndex: i, chapters: chapters.map((c, j) => ({ ...c, orderIndex: j })) })) })

const before = parts(
  ['P1', [
    chapter('A', { explanation: { content: 'a1' }, marks: [{ quote: 'q1', createdAt: 't1' }], favorite: { note: '' } }),
    chapter('B'),
    chapter('C', { explanation: { content: 'c1' }, images: [{ filename: 'x.png' }] }),
  ]],
)

describe('diffBooks', () => {
  it('finds nothing in an identical book', () => {
    expect(describeDiff(diffBooks(before, structuredClone(before)))).toEqual([])
  })

  it('matches chapters by title, so an inserted chapter is one new chapter, not a shifted book', () => {
    const after = parts(['P1', [
      chapter('New', { explanation: { content: 'n' } }),
      ...before.parts[0].chapters.map((c) => structuredClone(c)),
    ]])
    expect(describeDiff(diffBooks(before, after))).toEqual(['新增 1 章'])
  })

  it('counts explanations, marks, favorites, images, removed chapters and the status', () => {
    const after = parts(['P1', [
      chapter('A', { explanation: { content: 'a2' }, marks: [{ quote: 'q1', createdAt: 't1' }, { quote: 'q2', createdAt: 't2' }] }),
      chapter('B', { explanation: { content: 'b1' }, favorite: { note: '' } }),
    ]])
    after.readingStatus = 'FINISHED'
    expect(describeDiff(diffBooks(before, after))).toEqual([
      '删除 1 章', '新增讲解 1 章', '讲解更新 1 章', '新增 1 条标记', '新收藏 1 章', '取消收藏 1 章', '删除 1 张图片', '状态改为读完',
    ])
  })

  it('treats a chapter moved to another part as removed there and added here', () => {
    const after = parts(['P1', before.parts[0].chapters.slice(0, 2)], ['P2', [before.parts[0].chapters[2]]])
    const d = diffBooks(before, after)
    expect([d.chaptersAdded, d.chaptersRemoved]).toEqual([1, 1])
  })
})
