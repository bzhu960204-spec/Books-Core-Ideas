// Status and navigation bars that match the reading theme (improvement-roadmap.md #4).
// Android 15+ draws the app behind the bars (edge to edge), so the top bar's own color shows
// there and only the icon color needs setting; below Android 15 the status bar has its own
// background, which StatusBar.setBackgroundColor sets (a no-op on 15+).
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core'
import { StatusBar } from '@capacitor/status-bar'

/** True for a dark "#rrggbb" color (relative luminance below 0.4), which needs light icons. */
export function isDarkColor(hex) {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex ?? '')
  if (!m) return false
  const [r, g, b] = m.slice(1).map((h) => {
    const c = parseInt(h, 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.4
}

export async function applySystemBars(background) {
  if (!Capacitor.isNativePlatform()) return
  const style = isDarkColor(background) ? SystemBarsStyle.Dark : SystemBarsStyle.Light
  try {
    await StatusBar.setBackgroundColor({ color: background })
    // After the background: setBackgroundColor may pick an icon color from the background.
    await SystemBars.setStyle({ style })
  } catch {
    // Bars that keep the system's colors are cosmetic; never break the app over them.
  }
}
