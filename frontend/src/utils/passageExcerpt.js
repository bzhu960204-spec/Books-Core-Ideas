import { findAnchor, parseExplanationHtml } from './explanationAnchor';

// Blocks a passage is shown in whole; the outermost one around the passage
// counts, so a quote inside a list item shows the whole list.
const UNIT_TAGS = new Set([
  'P', 'UL', 'OL', 'DL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'TABLE', 'FIGURE',
]);
export const QUOTE_CLASS = 'passage-focus-quote';

function unitOf(node, root) {
  const start = node.nodeType === 1 ? node : node.parentNode;
  let unit = null;
  for (let el = start; el && el !== root; el = el.parentNode) {
    if (UNIT_TAGS.has(el.tagName)) unit = el;
  }
  return unit || (start === root ? node : start);
}

const hasContent = (el) => !!el.textContent.trim() || !!el.querySelector?.('img');

function neighbour(el, step) {
  let next = el[step];
  while (next && !hasContent(next)) next = next[step];
  return next || el;
}

// Wraps the text `range` covers in quote spans; whitespace between blocks is left alone.
function wrapQuote(range, doc) {
  const root = range.commonAncestorContainer;
  const nodes = [];
  if (root.nodeType === 3) {
    nodes.push(root);
  } else {
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (range.intersectsNode(n)) nodes.push(n);
    }
  }
  const parts = nodes.map(node => ({
    node,
    start: node === range.startContainer ? range.startOffset : 0,
    end: node === range.endContainer ? range.endOffset : node.length,
  })).filter(p => p.end > p.start && p.node.nodeValue.slice(p.start, p.end).trim());

  for (const { node, start, end } of parts) {
    let text = node;
    if (end < text.length) text.splitText(end);
    if (start > 0) text = text.splitText(start);
    const span = doc.createElement('span');
    span.className = QUOTE_CLASS;
    text.parentNode.replaceChild(span, text);
    span.appendChild(text);
  }
}

// The saved passage `anchor` as formatted HTML cut from the chapter's
// explanation `html`: the blocks holding the passage plus one block before and
// after, with the passage wrapped in quote spans. Null when it can't be found.
export function passageExcerptHtml(html, anchor) {
  if (!html || !anchor?.quote) return null;
  const root = parseExplanationHtml(html);
  const { range } = findAnchor(root, anchor);
  if (!range) return null;

  const doc = root.ownerDocument;
  const first = neighbour(unitOf(range.startContainer, root), 'previousElementSibling');
  const last = neighbour(unitOf(range.endContainer, root), 'nextElementSibling');
  wrapQuote(range, doc);

  const excerpt = doc.createRange();
  excerpt.setStartBefore(first);
  excerpt.setEndAfter(last);
  const box = doc.createElement('div');
  box.appendChild(excerpt.cloneContents());
  return box.innerHTML;
}
