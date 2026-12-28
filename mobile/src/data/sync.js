// Sync from the computer over the local network (plan.md §6): the backend's mobile sync port
// serves the migration ZIP to requests carrying the pairing code. Native HTTP is used, not
// fetch: the WebView's https://localhost origin may not call plain-http LAN addresses.
import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'

export const DEFAULT_PORT = 8090
export const TOKEN_HEADER = 'X-Sync-Token'
const STORAGE_KEY = 'bci-reader-sync'
const DOWNLOAD_PATH = 'bci-sync-export.zip'

/** "192.168.1.5", "192.168.1.5:8090" or "http://…/" -> "http://192.168.1.5:8090". */
export function normalizeAddress(input) {
  let s = (input ?? '').trim().replace(/\/+$/, '')
  if (!s) throw new Error('请填写电脑的地址')
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`
  let url
  try {
    url = new URL(s)
  } catch {
    throw new Error('地址格式不对，例如 192.168.1.5:8090')
  }
  if (!url.port) url.port = String(DEFAULT_PORT)
  return `${url.protocol}//${url.hostname}:${url.port}`
}

export function errorForStatus(status) {
  if (status === 401) return '配对码不对'
  if (status === 429) return '配对码错误次数太多，请 5 分钟后再试'
  if (status === 404) return '这个地址不是同步端口：请确认电脑端用 -MobileSync 启动，端口号也一致'
  return `电脑返回了错误（HTTP ${status}）`
}

export function loadSyncTarget() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
  } catch {
    return {}
  }
}

export function saveSyncTarget(target) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(target))
}

function networkError(e) {
  return new Error(`连不上电脑：${e.message || e}。请确认手机和电脑在同一个 Wi-Fi，电脑端已开启同步，并且防火墙允许 Java 访问网络。`)
}

/** { books, formatVersion } of the computer's library, or throws a readable error. */
export async function pingComputer(address, code) {
  const base = normalizeAddress(address)
  let res
  try {
    res = await CapacitorHttp.get({
      url: `${base}/api/mobile-sync/ping`,
      headers: { [TOKEN_HEADER]: code.trim() },
      connectTimeout: 5000,
      readTimeout: 5000,
    })
  } catch (e) {
    throw networkError(e)
  }
  if (res.status !== 200) throw new Error(errorForStatus(res.status))
  const data = typeof res.data === 'string' ? JSON.parse(res.data) : res.data
  if (data?.app !== 'books-core-ideas') throw new Error('这个地址上不是 Books Core Ideas')
  return data
}

/**
 * Downloads the whole library as a ZIP into the app's cache and returns it as a Blob for the
 * importer. `onProgress(bytes, total)` reports the download.
 */
export async function downloadArchive(address, code, onProgress) {
  if (!Capacitor.isNativePlatform()) throw new Error('从电脑同步只能在手机上的 App 里使用')
  const base = normalizeAddress(address)
  const listener = await Filesystem.addListener('progress', (p) => onProgress?.(p.bytes, p.contentLength))
  try {
    await Filesystem.downloadFile({
      url: `${base}/api/mobile-sync/export`,
      headers: { [TOKEN_HEADER]: code.trim() },
      path: DOWNLOAD_PATH,
      directory: Directory.Cache,
      progress: true,
      connectTimeout: 10000,
      readTimeout: 120000,
    })
  } catch (e) {
    throw networkError(e)
  } finally {
    listener.remove()
  }
  const { uri } = await Filesystem.getUri({ path: DOWNLOAD_PATH, directory: Directory.Cache })
  const res = await fetch(Capacitor.convertFileSrc(uri))
  return res.blob()
}

export async function removeDownload() {
  await Filesystem.deleteFile({ path: DOWNLOAD_PATH, directory: Directory.Cache }).catch(() => {})
}
