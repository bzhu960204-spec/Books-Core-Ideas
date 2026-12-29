// Sync from the computer over the local network (plan.md §6): the backend's mobile sync port
// serves the migration ZIP to requests carrying the pairing code. Native HTTP is used, not
// fetch: the WebView's https://localhost origin may not call plain-http LAN addresses.
import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { batches, editPayload } from './markUpload.js'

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

async function getJson(base, path, code) {
  let res
  try {
    res = await CapacitorHttp.get({
      url: `${base}${path}`,
      headers: { [TOKEN_HEADER]: code.trim() },
      connectTimeout: 5000,
      readTimeout: 15000,
    })
  } catch (e) {
    throw networkError(e)
  }
  return res
}

const parse = (res) => (typeof res.data === 'string' ? JSON.parse(res.data) : res.data)

/** { books, formatVersion } of the computer's library, or throws a readable error. */
export async function pingComputer(address, code) {
  const res = await getJson(normalizeAddress(address), '/api/mobile-sync/ping', code)
  if (res.status !== 200) throw new Error(errorForStatus(res.status))
  const data = parse(res)
  if (data?.app !== 'books-core-ideas') throw new Error('这个地址上不是 Books Core Ideas')
  return data
}

/** [{ id, title, author, collectionPaths }] of every book on the computer. */
export async function fetchComputerBooks(address, code) {
  const res = await getJson(normalizeAddress(address), '/api/mobile-sync/books', code)
  // ping succeeded first, so a 404 here means a backend from before choosing books.
  if (res.status === 404) throw new Error('电脑端的版本不支持选择书，请先更新电脑端')
  if (res.status !== 200) throw new Error(errorForStatus(res.status))
  const data = parse(res)
  if (!Array.isArray(data)) throw new Error('电脑返回的书目格式不对')
  return data
}

/** The export URL for these book IDs; null means every book. */
export function exportUrl(base, ids) {
  const url = `${base}/api/mobile-sync/export`
  return ids ? `${url}?ids=${ids.join(',')}` : url
}

/**
 * Sends the phone's pending mark edits (two-way-marks-sync.md §10 ②), in batches.
 * `onBatch(results)` gets each batch's results as soon as the computer has applied them, so a
 * later failure does not lose them. Throws a readable error on a network error, 401, 429 or
 * another failure; a computer too old to take edits (404) is `{ supported: false }`.
 */
export async function uploadMarkEdits(address, code, edits, onBatch) {
  const base = normalizeAddress(address)
  for (const batch of batches(edits.map(editPayload))) {
    let res
    try {
      res = await CapacitorHttp.post({
        url: `${base}/api/mobile-sync/marks`,
        headers: { [TOKEN_HEADER]: code.trim(), 'Content-Type': 'application/json' },
        data: { edits: batch },
        connectTimeout: 5000,
        readTimeout: 60000,
      })
    } catch (e) {
      throw networkError(e)
    }
    if (res.status === 404) return { supported: false }
    if (res.status !== 200) throw new Error(`上传修改失败：${errorForStatus(res.status)}`)
    const results = parse(res)?.results
    if (!Array.isArray(results)) throw new Error('上传修改失败：电脑返回的结果格式不对')
    await onBatch(results)
  }
  return { supported: true }
}

/**
 * Downloads the books with these computer IDs (null: all) as a ZIP into the app's cache and
 * returns it as a Blob for the importer. `onProgress(bytes, total)` reports the download.
 */
export async function downloadArchive(address, code, onProgress, ids = null) {
  if (!Capacitor.isNativePlatform()) throw new Error('从电脑同步只能在手机上的 App 里使用')
  if (ids && ids.length === 0) throw new Error('没有选择要同步的书')
  const base = normalizeAddress(address)
  const listener = await Filesystem.addListener('progress', (p) => onProgress?.(p.bytes, p.contentLength))
  try {
    await Filesystem.downloadFile({
      url: exportUrl(base, ids),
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
