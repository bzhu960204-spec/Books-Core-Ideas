// Swiping sideways in the reader to change chapter (improvement-roadmap.md #6).

export const SWIPE_MIN_DX = 80
export const SWIPE_MAX_MS = 800
// Android's back gesture starts at the screen edges; swipes starting there are left to it.
export const EDGE_PX = 24

/**
 * 'next' (swipe left), 'prev' (swipe right) or null for a gesture of dx, dy pixels over dt ms:
 * long enough, mostly horizontal (twice the vertical distance) and quick.
 */
export function classifySwipe({ dx, dy, dt }) {
  if (dt > SWIPE_MAX_MS || Math.abs(dx) < SWIPE_MIN_DX || Math.abs(dx) < 2 * Math.abs(dy)) return null
  return dx < 0 ? 'next' : 'prev'
}

/** True when the touch starts inside something that scrolls sideways (a wide table, code). */
export function inHorizontalScroller(target, stop) {
  for (let el = target; el && el !== stop; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1) {
      const overflow = getComputedStyle(el).overflowX
      if (overflow === 'auto' || overflow === 'scroll') return true
    }
  }
  return false
}

/**
 * Touch handlers for an element: calls onSwipe('next' | 'prev') for a sideways swipe, unless
 * disabled, multi-touch, from a screen edge, inside a sideways scroller, or selecting text.
 * `options()` returns the current { enabled, onSwipe }; the handlers are made once and keep
 * the gesture across re-renders.
 */
export function swipeHandlers(options) {
  let start = null
  return {
    onTouchStart(e) {
      start = null
      if (!options().enabled || e.touches.length !== 1) return
      const t = e.touches[0]
      if (t.clientX < EDGE_PX || t.clientX > window.innerWidth - EDGE_PX) return
      if (inHorizontalScroller(e.target, e.currentTarget)) return
      start = { x: t.clientX, y: t.clientY, time: e.timeStamp }
    },
    onTouchMove(e) {
      // A second finger makes it a pinch, not a swipe.
      if (e.touches.length > 1) start = null
    },
    onTouchEnd(e) {
      if (!start) return
      const t = e.changedTouches[0]
      const direction = classifySwipe({ dx: t.clientX - start.x, dy: t.clientY - start.y, dt: e.timeStamp - start.time })
      start = null
      if (direction && !window.getSelection()?.toString()) options().onSwipe(direction)
    },
  }
}
