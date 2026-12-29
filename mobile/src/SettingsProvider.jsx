// Reader preferences, kept in localStorage so they apply before the first paint.
// Themes are the desktop app's (frontend/src/themes.js); "auto" follows the system's
// light/dark setting.
import { useEffect, useMemo, useState } from 'react'
import { themes } from '@shared/themes.js'
import { SettingsContext } from './settingsContext.js'
import { applySystemBars } from './systemBars.js'

const STORAGE_KEY = 'bci-reader-settings'
const LIGHT = 'modernist'
const DARK = 'midnight'
const DEFAULTS = {
  theme: 'auto', fontScale: 1, lineHeight: 1.95, readerFont: 'theme', paragraphGap: 0.7, pageMargin: 16,
  keepAwake: true, immersive: true, swipeChapters: true,
}
const DARK_QUERY = '(prefers-color-scheme: dark)'

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') }
  } catch {
    return DEFAULTS
  }
}

function useSystemDark() {
  const [dark, setDark] = useState(() => window.matchMedia?.(DARK_QUERY).matches ?? false)
  useEffect(() => {
    const mq = window.matchMedia?.(DARK_QUERY)
    if (!mq) return undefined
    const onChange = () => setDark(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return dark
}

export default function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(load)
  const systemDark = useSystemDark()
  const themeKey = settings.theme === 'auto' || !themes[settings.theme]
    ? (systemDark ? DARK : LIGHT)
    : settings.theme

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  }, [settings])

  useEffect(() => {
    const theme = themes[themeKey]
    const root = document.documentElement
    Object.entries(theme.vars).forEach(([k, v]) => root.style.setProperty(k, v))
    root.dataset.theme = themeKey
    root.style.colorScheme = themeKey === DARK ? 'dark' : 'light'
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme.vars['--bg-primary'])
    applySystemBars(theme.vars['--bg-primary'])
  }, [themeKey])

  const value = useMemo(() => ({
    ...settings,
    themeKey,
    update: (patch) => setSettings((s) => ({ ...s, ...patch })),
  }), [settings, themeKey])

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}
