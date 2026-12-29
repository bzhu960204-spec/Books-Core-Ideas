import { useEffect, useRef } from 'react';

// "Real reading" (design.md §4.1): the reader stayed this long with the page visible…
export const ENGAGED_DWELL_MS = 30_000;
// …and scrolled at least this many screens (a chapter that fits on the screen needs none).
export const ENGAGED_SCREENS = 1;
// Once reading, the position is saved this long after scrolling stops.
export const SAVE_DELAY_MS = 1_500;

/**
 * Saves the reading position of an open explanation automatically, but only once the
 * visit is real reading, so a quick look at another chapter (or a jump to a bookmark or
 * passage) leaves "continue reading" alone. From then on the position is saved when
 * scrolling stops, when the page is hidden or closed, and when the reader closes.
 * `onSave(scrollRatio, { keepalive })`: keepalive is set when the page may be going away.
 * `active`: the text is shown (not editing); time and scrolling count only then.
 * Returns `jumped()`: call it right after moving the text programmatically (e.g. to a
 * bookmark), so that jump is not counted as scrolling.
 */
export function useAutoProgress({ bodyRef, active, onSave }) {
  const onSaveRef = useRef(onSave);
  useEffect(() => { onSaveRef.current = onSave; });
  // Kept across edit/view switches of the same chapter.
  const visit = useRef({ visibleMs: 0, since: null, scrolled: 0, lastTop: null, ratio: 0, engaged: false });

  useEffect(() => {
    const el = bodyRef.current;
    if (!active || !el) return undefined;
    const v = visit.current;
    let saveTimer = null;
    let dwellTimer = null;

    const fits = () => el.scrollHeight - el.clientHeight <= 0;
    const currentRatio = () => {
      const max = el.scrollHeight - el.clientHeight;
      return max > 0 ? Math.min(1, Math.max(0, el.scrollTop / max)) : 1;
    };
    const visibleFor = () => v.visibleMs + (v.since != null ? Date.now() - v.since : 0);
    const pause = () => {
      if (v.since != null) v.visibleMs += Date.now() - v.since;
      v.since = null;
      clearTimeout(dwellTimer);
    };
    // The ratio is tracked as it changes: when the reader closes, the element is already gone.
    const save = (options) => {
      clearTimeout(saveTimer);
      saveTimer = null;
      if (v.engaged) onSaveRef.current?.(v.ratio, options ?? {});
    };
    const check = () => {
      if (v.engaged) return;
      const dwelt = visibleFor() >= ENGAGED_DWELL_MS;
      if (dwelt && (fits() || v.scrolled >= el.clientHeight * ENGAGED_SCREENS)) {
        v.engaged = true;
        save();
      } else if (!dwelt && v.since != null) {
        clearTimeout(dwellTimer);
        dwellTimer = setTimeout(check, ENGAGED_DWELL_MS - visibleFor());
      }
    };

    const onScroll = () => {
      if (v.lastTop == null) return;
      v.scrolled += Math.abs(el.scrollTop - v.lastTop);
      v.lastTop = el.scrollTop;
      v.ratio = currentRatio();
      if (v.engaged) {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(save, SAVE_DELAY_MS);
      } else {
        check();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        pause();
        save({ keepalive: true });
      } else if (v.since == null) {
        v.since = Date.now();
        check();
      }
    };
    const onPageHide = () => save({ keepalive: true });

    // Start counting after the reader has restored its position (useReadingPosition, also
    // in an animation frame and set up earlier), so that jump is not counted as scrolling.
    const start = requestAnimationFrame(() => {
      v.lastTop = el.scrollTop;
      v.ratio = currentRatio();
      if (document.visibilityState !== 'hidden') v.since = Date.now();
      check();
    });
    el.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      cancelAnimationFrame(start);
      el.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      pause();
      v.lastTop = null;
      save({ keepalive: true });
    };
  }, [active, bodyRef]);

  return {
    jumped: () => {
      const el = bodyRef.current;
      if (el && visit.current.lastTop != null) visit.current.lastTop = el.scrollTop;
    },
  };
}
