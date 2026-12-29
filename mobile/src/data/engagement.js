// When a visit to a chapter counts as real reading (doc/reading-progress-and-bookmarks/design.md
// §4.1), the same rule as the web reader (frontend useAutoProgress.js): the page was visible this
// long, and the reader scrolled at least this many screens themselves (a chapter that fits on the
// screen needs none). Until then the visit saves nothing, so a quick look at another chapter, or
// a jump to a mark, bookmark or search match, leaves "继续阅读" alone.
export const ENGAGED_DWELL_MS = 30_000
export const ENGAGED_SCREENS = 1

/**
 * A visit to a chapter: visible time and the reader's own scrolling. `moveTo(top, byReader)`
 * counts the distance only when the reader moved the text (a jump to a mark or a search match
 * is not reading). Once `check` finds the visit is reading, it stays so.
 */
export function createVisit(now = Date.now) {
  let visibleMs = 0
  let since = null
  let scrolled = 0
  let lastTop = null
  let engaged = false
  const visibleFor = () => visibleMs + (since !== null ? now() - since : 0)
  return {
    start(top, visible) {
      lastTop = top
      if (visible && since === null) since = now()
    },
    show() {
      if (since === null) since = now()
    },
    hide() {
      if (since !== null) visibleMs += now() - since
      since = null
    },
    moveTo(top, byReader) {
      if (lastTop !== null && byReader) scrolled += Math.abs(top - lastTop)
      lastTop = top
    },
    /** How long until the visit has been visible long enough (0 once it has). */
    msToDwell() {
      return Math.max(0, ENGAGED_DWELL_MS - visibleFor())
    },
    /** Whether the visit is reading, for a screen `screenHeight` high; `fits`: the chapter fits on it. */
    check(screenHeight, fits) {
      if (!engaged && visibleFor() >= ENGAGED_DWELL_MS && (fits || scrolled >= screenHeight * ENGAGED_SCREENS)) {
        engaged = true
      }
      return engaged
    },
    get engaged() {
      return engaged
    },
  }
}
