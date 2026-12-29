// Hands a backup file to the user: the Android share sheet (WeChat, a cloud drive, Files…)
// on the phone, a download in the browser.
import { Capacitor } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

/** Resolves true when shared or downloaded, false when the user closed the share sheet. */
export async function shareTextFile(name, text) {
  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: name })
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return true
  }
  const { uri } = await Filesystem.writeFile({ path: name, directory: Directory.Cache, data: text, encoding: Encoding.UTF8 })
  try {
    await Share.share({ title: name, files: [uri], dialogTitle: '保存或发送备份' })
    return true
  } catch (e) {
    if (/cancel/i.test(e?.message ?? '')) return false
    throw e
  }
}
