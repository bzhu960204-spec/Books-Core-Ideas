import { describe, expect, it } from 'vitest'
import { readerStyle } from './settingsContext.js'

describe('readerStyle', () => {
  const base = { fontScale: 1.1, lineHeight: 1.8, readerFont: 'theme', paragraphGap: 0.7, pageMargin: 16 }

  it('passes the typography settings as CSS variables', () => {
    expect(readerStyle(base)).toEqual({
      'data-font': undefined,
      style: { '--reader-font-scale': 1.1, '--reader-line-height': 1.8, '--reader-paragraph-gap': '0.7em', '--reader-margin': '16px' },
    })
  })

  it('sets a font family only for a chosen font, never for the theme default or an unknown one', () => {
    const serif = readerStyle({ ...base, readerFont: 'serif' })
    expect(serif['data-font']).toBe('serif')
    expect(serif.style['--reader-font-family']).toContain('serif')
    expect(readerStyle({ ...base, readerFont: 'comic' }).style).not.toHaveProperty('--reader-font-family')
  })
})
