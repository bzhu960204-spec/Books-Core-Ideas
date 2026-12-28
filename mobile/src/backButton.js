// Android back button: closes the top overlay (sheet, image viewer) first, then goes back
// in the WebView history, and only exits the app from the first page.
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { useEffect, useRef } from 'react'

const overlays = []

export function installBackButton() {
  if (!Capacitor.isNativePlatform()) return
  CapacitorApp.addListener('backButton', ({ canGoBack }) => {
    const top = overlays.at(-1)
    if (top) top.current()
    else if (canGoBack) window.history.back()
    else CapacitorApp.exitApp()
  })
}

// While `open`, the back button calls `onClose` instead of navigating.
export function useBackToClose(open, onClose) {
  const ref = useRef(onClose)
  useEffect(() => {
    ref.current = onClose
  })
  useEffect(() => {
    if (!open) return undefined
    overlays.push(ref)
    return () => {
      const i = overlays.lastIndexOf(ref)
      if (i >= 0) overlays.splice(i, 1)
    }
  }, [open])
}
