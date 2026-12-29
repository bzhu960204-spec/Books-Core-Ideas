// Book files live in the app's private data directory: books/<dirId>/book.json and
// books/<dirId>/images/*. On the web (npm run dev) Capacitor stores them in IndexedDB.
import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'

const directory = Directory.Data

function toBase64(bytes) {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

async function exists(path) {
  try {
    await Filesystem.stat({ path, directory })
    return true
  } catch {
    return false
  }
}

export const deviceStorage = {
  exists,
  async writeText(path, text) {
    await Filesystem.writeFile({ path, directory, data: text, encoding: 'utf8', recursive: true })
  },
  async writeBytes(path, bytes) {
    await Filesystem.writeFile({ path, directory, data: toBase64(bytes), recursive: true })
  },
  async readText(path) {
    const { data } = await Filesystem.readFile({ path, directory, encoding: 'utf8' })
    return data
  },
  // A URL the WebView can load: a local-file URL on the device, a data: URL on the web
  // (where Capacitor keeps files in IndexedDB).
  async fileUrl(path, contentType) {
    if (Capacitor.isNativePlatform()) {
      const { uri } = await Filesystem.getUri({ path, directory })
      return Capacitor.convertFileSrc(uri)
    }
    const { data } = await Filesystem.readFile({ path, directory })
    return typeof data === 'string' ? `data:${contentType};base64,${data}` : URL.createObjectURL(data)
  },
  async remove(path) {
    if (await exists(path)) await Filesystem.rmdir({ path, directory, recursive: true })
  },
  async rename(from, to) {
    await Filesystem.rename({ from, to, directory, toDirectory: directory })
  },
  /** Bytes in a directory and all its subdirectories; 0 when it does not exist. */
  async dirSize(path) {
    let files
    try {
      ({ files } = await Filesystem.readdir({ path, directory }))
    } catch {
      return 0
    }
    let total = 0
    for (const f of files) {
      total += f.type === 'directory' ? await deviceStorage.dirSize(`${path}/${f.name}`) : (f.size ?? 0)
    }
    return total
  },
}
