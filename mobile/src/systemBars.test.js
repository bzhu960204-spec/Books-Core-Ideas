import { describe, expect, it } from 'vitest'
import { themes } from '@shared/themes.js'
import { isDarkColor } from './systemBars.js'

describe('isDarkColor', () => {
  it('picks light icons only for dark backgrounds', () => {
    expect(isDarkColor('#1E1E2E')).toBe(true)
    expect(isDarkColor('#000000')).toBe(true)
    expect(isDarkColor('#FAFAFA')).toBe(false)
    expect(isDarkColor('#FFF8E1')).toBe(false)
    expect(isDarkColor('not a color')).toBe(false)
  })

  it('classes every theme as its color scheme', () => {
    const dark = Object.entries(themes).filter(([, t]) => isDarkColor(t.vars['--bg-primary'])).map(([k]) => k)
    expect(dark).toEqual(['midnight'])
  })
})
