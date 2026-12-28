import { createContext, useContext } from 'react'
import { themes } from '@shared/themes.js'

export const FONT_SCALES = [0.85, 0.95, 1, 1.1, 1.2, 1.35, 1.5, 1.7]
export const LINE_HEIGHTS = [1.6, 1.8, 1.95, 2.2]
export const THEME_OPTIONS = [
  { key: 'auto', name: '跟随系统' },
  ...Object.entries(themes).map(([key, t]) => ({ key, name: `${t.icon} ${t.name}` })),
]

export const SettingsContext = createContext(null)

/** { theme, themeKey, fontScale, lineHeight, update(patch) } */
export function useSettings() {
  return useContext(SettingsContext)
}
