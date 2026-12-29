import { describe, expect, it } from 'vitest'
import { ENGAGED_DWELL_MS, createVisit } from './engagement.js'

const SCREEN = 800

function visitAt(start = 0) {
  let t = 1000
  const clock = { now: () => t, pass: (ms) => { t += ms } }
  const visit = createVisit(clock.now)
  visit.start(start, true)
  return { visit, clock }
}

describe('createVisit', () => {
  it('is not reading after a quick look, however far it scrolled', () => {
    const { visit, clock } = visitAt()
    visit.moveTo(3000, true)
    clock.pass(ENGAGED_DWELL_MS - 1)
    expect(visit.check(SCREEN, false)).toBe(false)
  })

  it('needs a screen of the reader’s own scrolling as well as the time', () => {
    const { visit, clock } = visitAt()
    clock.pass(ENGAGED_DWELL_MS)
    visit.moveTo(SCREEN - 1, true)
    expect(visit.check(SCREEN, false)).toBe(false)
    visit.moveTo(SCREEN, true)
    expect(visit.check(SCREEN, false)).toBe(true)
  })

  it('does not count jumps (to a mark, a search match) as scrolling', () => {
    const { visit, clock } = visitAt(500)
    visit.moveTo(4000, false)
    visit.moveTo(4100, true)
    clock.pass(ENGAGED_DWELL_MS)
    expect(visit.check(SCREEN, false)).toBe(false)
  })

  it('reads a chapter that fits on the screen by staying long enough', () => {
    const { visit, clock } = visitAt()
    clock.pass(ENGAGED_DWELL_MS)
    expect(visit.check(SCREEN, true)).toBe(true)
  })

  it('counts only visible time, and stays reading once it is', () => {
    const { visit, clock } = visitAt()
    visit.moveTo(SCREEN, true)
    clock.pass(10_000)
    visit.hide()
    clock.pass(ENGAGED_DWELL_MS)
    expect(visit.check(SCREEN, false)).toBe(false)
    expect(visit.msToDwell()).toBe(ENGAGED_DWELL_MS - 10_000)

    visit.show()
    clock.pass(ENGAGED_DWELL_MS - 10_000)
    expect(visit.msToDwell()).toBe(0)
    expect(visit.check(SCREEN, false)).toBe(true)
    visit.hide()
    expect(visit.engaged).toBe(true)
  })
})
