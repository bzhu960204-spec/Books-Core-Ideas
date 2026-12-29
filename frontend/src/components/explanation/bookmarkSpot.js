import { excerptAt, findBookmark, flashRange } from '../../utils/explanationAnchor';

// Room left above a bookmark's first words when jumping to it (it was the top line).
const TOP_GAP = 16;

/** The reader's current position (0..1) in the scrolling element. */
export function scrollRatioOf(scroller) {
  if (!scroller) return 0;
  const max = scroller.scrollHeight - scroller.clientHeight;
  return max > 0 ? Math.min(1, Math.max(0, scroller.scrollTop / max)) : 0;
}

/**
 * The spot to bookmark: the position and the first words at the top of the reader
 * (as the phone app does), so the bookmark can be recognized and found again.
 */
export function bookmarkSpot(scroller, root) {
  const scrollRatio = scrollRatioOf(scroller);
  if (!scroller || !root) return { scrollRatio, excerpt: '' };
  const box = scroller.getBoundingClientRect();
  const style = window.getComputedStyle(scroller);
  const x = box.left + (parseFloat(style.paddingLeft) || 0) + 4;
  const y = box.top + (parseFloat(style.paddingTop) || 0) + 8;
  let node = null;
  let offset = 0;
  if (document.caretRangeFromPoint) {
    const range = document.caretRangeFromPoint(x, y);
    if (range) { node = range.startContainer; offset = range.startOffset; }
  } else if (document.caretPositionFromPoint) {
    const position = document.caretPositionFromPoint(x, y);
    if (position) { node = position.offsetNode; offset = position.offset; }
  }
  return { scrollRatio, excerpt: excerptAt(root, node, offset) };
}

/**
 * Scrolls to a bookmark: its excerpt (put at the top and flashed) when the text still has
 * it, otherwise its saved position. Returns a cleanup for the flash, or null.
 */
export function goToBookmark(scroller, root, bookmark) {
  if (!scroller || !root) return null;
  const { range, ratio } = findBookmark(root, bookmark);
  if (range) {
    scroller.scrollTop += range.getBoundingClientRect().top - scroller.getBoundingClientRect().top - TOP_GAP;
    return flashRange(range);
  }
  const max = scroller.scrollHeight - scroller.clientHeight;
  scroller.scrollTop = max > 0 ? ratio * max : 0;
  return null;
}
