// Keeps the screen on while reading (improvement-roadmap.md #3). On Android the plugin sets
// FLAG_KEEP_SCREEN_ON on the activity; in the browser it uses the Screen Wake Lock API.
import { KeepAwake } from '@capacitor-community/keep-awake'
import { useEffect } from 'react'

export function useKeepAwake(enabled) {
  useEffect(() => {
    if (!enabled) return undefined
    // Unsupported (an old browser) or refused (a hidden page) just means normal sleep.
    KeepAwake.keepAwake().catch(() => {})
    return () => {
      KeepAwake.allowSleep().catch(() => {})
    }
  }, [enabled])
}
