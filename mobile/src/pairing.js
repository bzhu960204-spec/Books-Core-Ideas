// Pairing with the computer by its QR code (plan.md §6.4): scanned in the app with the Google code
// scanner (Google Play services draws it, so the app needs no camera permission), or with the
// system camera, which opens the app with the bci-sync://pair?... link (AndroidManifest.xml).
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { BarcodeFormat, BarcodeScanner } from '@capacitor-mlkit/barcode-scanning'
import { parsePairingLink, saveSyncTarget, targetFromLink } from './data/sync.js'
import { navigate, paths } from './router.js'

/** The QR code's text, or null when the user cancels. */
export async function scanQrCode() {
  if (!Capacitor.isNativePlatform()) throw new Error('只能在手机上的 App 里扫码，请手动填写电脑地址和配对码')
  let available
  try {
    ({ available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable())
  } catch {
    throw new Error('这台手机不支持扫码（需要 Google Play 服务），请手动填写电脑地址和配对码')
  }
  if (!available) {
    await BarcodeScanner.installGoogleBarcodeScannerModule().catch(() => {})
    throw new Error('正在下载扫码组件，请稍等片刻再点一次“扫码配对”。手机没有 Google Play 服务时，请手动填写')
  }
  try {
    const { barcodes } = await BarcodeScanner.scan({ formats: [BarcodeFormat.QrCode] })
    return barcodes[0]?.rawValue ?? null
  } catch (e) {
    if (/cancel/i.test(e?.message ?? '')) return null
    throw e
  }
}

/** Saves the link's sync target and opens the sync page, which connects at once. */
function openPairingLink(url) {
  const link = parsePairingLink(url)
  if (!link) return
  saveSyncTarget(targetFromLink(link))
  navigate(paths.sync({ link: Date.now() }))
}

export function installPairingLinks() {
  if (!Capacitor.isNativePlatform()) return
  CapacitorApp.getLaunchUrl().then((launch) => launch?.url && openPairingLink(launch.url)).catch(() => {})
  CapacitorApp.addListener('appUrlOpen', ({ url }) => openPairingLink(url))
}
