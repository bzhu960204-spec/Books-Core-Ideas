import { createContext, useContext } from 'react'
import { themes } from '@shared/themes.js'

export const FONT_SCALES = [0.85, 0.95, 1, 1.1, 1.2, 1.35, 1.5, 1.7]
export const LINE_HEIGHTS = [1.6, 1.8, 1.95, 2.2]
// Reader typography (improvement-roadmap.md #8). "theme" keeps the theme's own fonts. CJK serif
// fonts are not on every phone; Android then falls back to its sans CJK font for Chinese.
export const READER_FONTS = [
  { key: 'theme', name: '主题默认' },
  { key: 'serif', name: '衬线（宋体）', family: "'Noto Serif CJK SC', 'Noto Serif SC', 'Source Han Serif SC', 'Songti SC', Georgia, serif" },
  { key: 'sans', name: '无衬线（黑体）', family: "'Noto Sans CJK SC', 'Noto Sans SC', 'Source Han Sans SC', system-ui, sans-serif" },
]
// Space after a paragraph, in em; 0.7 matches the default look.
export const PARAGRAPH_GAPS = [{ value: 0.35, name: '紧凑' }, { value: 0.7, name: '标准' }, { value: 1.2, name: '宽松' }]
// Left and right page margin, in px; 16 matches the default look.
export const PAGE_MARGINS = [{ value: 8, name: '窄' }, { value: 16, name: '标准' }, { value: 28, name: '宽' }]
export const THEME_OPTIONS = [
  { key: 'auto', name: '跟随系统' },
  ...Object.entries(themes).map(([key, t]) => ({ key, name: `${t.icon} ${t.name}` })),
]

export const SettingsContext = createContext(null)

/** { theme, themeKey, fontScale, lineHeight, readerFont, paragraphGap, pageMargin, …, update(patch) } */
export function useSettings() {
  return useContext(SettingsContext)
}

/** Props for an element showing reader text: the typography settings as CSS variables. */
export function readerStyle({ fontScale, lineHeight, readerFont, paragraphGap, pageMargin }) {
  const font = READER_FONTS.find((f) => f.key === readerFont)?.family
  return {
    'data-font': font ? readerFont : undefined,
    style: {
      '--reader-font-scale': fontScale,
      '--reader-line-height': lineHeight,
      '--reader-paragraph-gap': `${paragraphGap}em`,
      '--reader-margin': `${pageMargin}px`,
      ...(font ? { '--reader-font-family': font } : {}),
    },
  }
}
