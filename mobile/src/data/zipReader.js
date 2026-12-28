// Minimal random-access ZIP reader over a Blob/File. Reads the central directory, then
// slices and inflates one entry at a time, so a large archive is never held in memory.
// Works with archives written by java.util.zip.ZipOutputStream (data descriptors), since
// sizes come from the central directory, not from the local headers.
import { inflateSync } from 'fflate'

// Same guards as the backend importer (doc/migration-feature.md §7).
export const MAX_ENTRIES = 50000
export const MAX_TOTAL_UNCOMPRESSED = 500 * 1024 * 1024

const EOCD_SIG = 0x06054b50
const CDH_SIG = 0x02014b50
const LFH_SIG = 0x04034b50
const EOCD_MIN = 22
const MAX_COMMENT = 0xffff

export class ZipError extends Error {}

async function readBytes(blob, start, end) {
  return new Uint8Array(await blob.slice(start, end).arrayBuffer())
}

function findEocd(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let i = bytes.length - EOCD_MIN; i >= 0; i--) {
    if (view.getUint32(i, true) === EOCD_SIG) return i
  }
  return -1
}

export async function openZip(blob) {
  const tailStart = Math.max(0, blob.size - EOCD_MIN - MAX_COMMENT)
  const tail = await readBytes(blob, tailStart, blob.size)
  const at = findEocd(tail)
  if (at < 0) throw new ZipError('不是有效的 ZIP 文件')
  const eocd = new DataView(tail.buffer, tail.byteOffset + at)
  const count = eocd.getUint16(10, true)
  const cdSize = eocd.getUint32(12, true)
  const cdOffset = eocd.getUint32(16, true)
  if (count === 0xffff || cdOffset === 0xffffffff) throw new ZipError('不支持 ZIP64 归档')
  if (count > MAX_ENTRIES) throw new ZipError(`ZIP 条目过多（${count}）`)

  const cd = await readBytes(blob, cdOffset, cdOffset + cdSize)
  const view = new DataView(cd.buffer, cd.byteOffset, cd.byteLength)
  const decoder = new TextDecoder()
  const entries = new Map()
  let total = 0
  let p = 0
  for (let i = 0; i < count; i++) {
    if (p + 46 > cd.length || view.getUint32(p, true) !== CDH_SIG) throw new ZipError('ZIP 目录已损坏')
    const method = view.getUint16(p + 10, true)
    const compressedSize = view.getUint32(p + 20, true)
    const size = view.getUint32(p + 24, true)
    const nameLen = view.getUint16(p + 28, true)
    const extraLen = view.getUint16(p + 30, true)
    const commentLen = view.getUint16(p + 32, true)
    const localOffset = view.getUint32(p + 42, true)
    const name = decoder.decode(cd.subarray(p + 46, p + 46 + nameLen)).replaceAll('\\', '/')
    p += 46 + nameLen + extraLen + commentLen
    if (name.endsWith('/')) continue
    total += size
    if (total > MAX_TOTAL_UNCOMPRESSED) throw new ZipError('ZIP 解压后过大')
    entries.set(name, { name, method, compressedSize, size, localOffset })
  }

  async function read(name) {
    const entry = entries.get(name)
    if (!entry) return null
    const header = await readBytes(blob, entry.localOffset, entry.localOffset + 30)
    const hv = new DataView(header.buffer, header.byteOffset, header.byteLength)
    if (header.length < 30 || hv.getUint32(0, true) !== LFH_SIG) throw new ZipError(`ZIP 条目已损坏：${name}`)
    const dataStart = entry.localOffset + 30 + hv.getUint16(26, true) + hv.getUint16(28, true)
    const raw = await readBytes(blob, dataStart, dataStart + entry.compressedSize)
    let data
    if (entry.method === 0) data = raw
    else if (entry.method === 8) data = inflateSync(raw)
    else throw new ZipError(`不支持的压缩方式 ${entry.method}：${name}`)
    // Each entry must inflate to exactly its declared size (the totals check relies on it).
    if (data.length !== entry.size) throw new ZipError(`ZIP 条目已损坏：${name}`)
    return data
  }

  async function readText(name) {
    const data = await read(name)
    return data === null ? null : decoder.decode(data)
  }

  return { entries, read, readText }
}
