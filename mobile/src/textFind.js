// Finding text in the rendered explanation (full-text search results, improvement-roadmap.md
// #9, and in-chapter find, #7). Matches are case-insensitive and may span elements; the
// text searched is the root's text nodes in order, i.e. its textContent, which is also what
// the search index stores (search.js htmlText), so "the n-th match" means the same in both.

const lower = (s) => s.toLocaleLowerCase()

/** Start offsets of every match of `query` in `text`, case-insensitive, not overlapping. */
export function matchOffsets(text, query) {
  const q = lower(query)
  if (!q) return []
  const t = lower(text)
  // Lower-casing can change the length of a few characters (e.g. "İ"); offsets then refer to
  // the lower-cased text, which is close enough for locating and snippets.
  const offsets = []
  for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + q.length)) offsets.push(i)
  return offsets
}

/** A DOM Range for every match of `query` under `root`, in document order. */
export function findTextRanges(root, query) {
  if (!root || !query) return []
  const nodes = []
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let text = ''
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push({ node, start: text.length })
    text += node.data
  }
  const at = (offset) => {
    // The last node starting at or before the offset (binary search).
    let lo = 0
    let hi = nodes.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (nodes[mid].start <= offset) lo = mid
      else hi = mid - 1
    }
    return { node: nodes[lo].node, offset: offset - nodes[lo].start }
  }
  return matchOffsets(text, query).map((start) => {
    const range = root.ownerDocument.createRange()
    const a = at(start)
    const b = at(start + query.length - 1)
    range.setStart(a.node, a.offset)
    range.setEnd(b.node, b.offset + 1)
    return range
  })
}
