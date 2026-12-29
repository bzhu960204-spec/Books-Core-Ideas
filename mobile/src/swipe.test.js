// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { EDGE_PX, SWIPE_MAX_MS, SWIPE_MIN_DX, classifySwipe, swipeHandlers } from './swipe.js'

describe('classifySwipe', () => {
  it('turns a quick, mostly sideways swipe into next (left) or prev (right)', () => {
    expect(classifySwipe({ dx: -120, dy: 20, dt: 200 })).toBe('next')
    expect(classifySwipe({ dx: 120, dy: -30, dt: 200 })).toBe('prev')
  })

  it('ignores short, slanted or slow gestures', () => {
    expect(classifySwipe({ dx: -(SWIPE_MIN_DX - 1), dy: 0, dt: 100 })).toBeNull()
    expect(classifySwipe({ dx: -120, dy: 70, dt: 100 })).toBeNull()
    expect(classifySwipe({ dx: -120, dy: 0, dt: SWIPE_MAX_MS + 1 })).toBeNull()
  })
})

describe('swipeHandlers', () => {
  const touch = (x, y) => ({ clientX: x, clientY: y })
  const el = document.createElement('div')
  function run(handlers, from, to, { touches = 1, dt = 200 } = {}) {
    handlers.onTouchStart({ touches: Array(touches).fill(touch(...from)), target: el, currentTarget: el, timeStamp: 0 })
    handlers.onTouchEnd({ changedTouches: [touch(...to)], timeStamp: dt })
  }

  it('reports a swipe, reading the options when the gesture ends', () => {
    const onSwipe = vi.fn()
    const handlers = swipeHandlers(() => ({ enabled: true, onSwipe }))
    run(handlers, [300, 400], [150, 410])
    expect(onSwipe).toHaveBeenCalledWith('next')
  })

  it('leaves edge swipes to the system back gesture, and ignores pinches or a disabled reader', () => {
    const onSwipe = vi.fn()
    run(swipeHandlers(() => ({ enabled: true, onSwipe })), [EDGE_PX - 1, 400], [200, 400])
    run(swipeHandlers(() => ({ enabled: true, onSwipe })), [300, 400], [150, 400], { touches: 2 })
    run(swipeHandlers(() => ({ enabled: false, onSwipe })), [300, 400], [150, 400])
    expect(onSwipe).not.toHaveBeenCalled()
  })
})
