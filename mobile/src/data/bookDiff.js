// What changed in a book imported again (improvement-roadmap.md #12): the phone's previous
// book.json against the new one. Chapter keys are positions, which shift when a chapter is
// inserted on the computer, so chapters are matched by part and chapter title instead.
import { READING_LABEL } from '../util.js'
import { chaptersOf } from './archive.js'

const identity = ({ chapter, part }) => `${part?.title ?? ''}\0${chapter.title ?? ''}`

// Multiset of keys, so duplicate titles still pair up one to one.
function bag(items, keyOf) {
  const m = new Map()
  for (const it of items) {
    const k = keyOf(it)
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(it)
  }
  return m
}

function countMissing(from, to, keyOf) {
  const remaining = bag(to, keyOf)
  let missing = 0
  for (const it of from) {
    const list = remaining.get(keyOf(it))
    if (list?.length) list.pop()
    else missing++
  }
  return missing
}

const markKey = (m) => `${m.chapterId}\0${m.quote ?? ''}\0${m.createdAt ?? ''}`
const imageKey = (i) => `${i.chapterId}\0${i.filename ?? ''}`

function flatten(book) {
  const chapters = chaptersOf(book).map((c) => ({ id: identity(c), chapter: c.chapter }))
  return {
    chapters,
    marks: chapters.flatMap((c) => (c.chapter.marks ?? []).map((m) => ({ ...m, chapterId: c.id }))),
    images: chapters.flatMap((c) => (c.chapter.images ?? []).map((i) => ({ ...i, chapterId: c.id }))),
    favorites: chapters.filter((c) => c.chapter.favorite).map((c) => ({ chapterId: c.id })),
  }
}

/** Counts of what changed from `oldBook` to `newBook` (both book.json objects). */
export function diffBooks(oldBook, newBook) {
  const before = flatten(oldBook)
  const after = flatten(newBook)
  const id = (c) => c.id

  let explanationsAdded = 0
  let explanationsUpdated = 0
  const old = bag(before.chapters, id)
  for (const c of after.chapters) {
    const prev = old.get(c.id)?.shift()
    if (!prev) continue
    const was = prev.chapter.explanation?.content ?? ''
    const now = c.chapter.explanation?.content ?? ''
    if (!was && now) explanationsAdded++
    else if (was && now && was !== now) explanationsUpdated++
  }

  return {
    chaptersAdded: countMissing(after.chapters, before.chapters, id),
    chaptersRemoved: countMissing(before.chapters, after.chapters, id),
    explanationsAdded,
    explanationsUpdated,
    marksAdded: countMissing(after.marks, before.marks, markKey),
    marksRemoved: countMissing(before.marks, after.marks, markKey),
    favoritesAdded: countMissing(after.favorites, before.favorites, (f) => f.chapterId),
    favoritesRemoved: countMissing(before.favorites, after.favorites, (f) => f.chapterId),
    imagesAdded: countMissing(after.images, before.images, imageKey),
    imagesRemoved: countMissing(before.images, after.images, imageKey),
    status: (oldBook.readingStatus ?? null) === (newBook.readingStatus ?? null)
      ? null
      : { from: oldBook.readingStatus ?? null, to: newBook.readingStatus ?? null },
  }
}

/** The changes as short phrases ("新增 2 章", …); empty when nothing changed. */
export function describeDiff(d) {
  const parts = [
    d.chaptersAdded && `新增 ${d.chaptersAdded} 章`,
    d.chaptersRemoved && `删除 ${d.chaptersRemoved} 章`,
    d.explanationsAdded && `新增讲解 ${d.explanationsAdded} 章`,
    d.explanationsUpdated && `讲解更新 ${d.explanationsUpdated} 章`,
    d.marksAdded && `新增 ${d.marksAdded} 条标记`,
    d.marksRemoved && `删除 ${d.marksRemoved} 条标记`,
    d.favoritesAdded && `新收藏 ${d.favoritesAdded} 章`,
    d.favoritesRemoved && `取消收藏 ${d.favoritesRemoved} 章`,
    d.imagesAdded && `新增 ${d.imagesAdded} 张图片`,
    d.imagesRemoved && `删除 ${d.imagesRemoved} 张图片`,
    d.status && `状态改为${d.status.to ? READING_LABEL[d.status.to] ?? d.status.to : '未设置'}`,
  ]
  return parts.filter(Boolean)
}
