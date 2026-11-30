import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { net, protocol } from 'electron'
import { currentWorkspace, resolveInside } from './workspace'

/**
 * Local assets.
 *
 * Images live in `<workspace>/images/`, referenced from markdown by relative
 * path (`images/ab12.png`). The renderer displays them through the `nlfile://`
 * scheme, so the stored path stays portable while the view still gets bytes.
 */

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
}

export const IMAGE_SCHEME = 'nlfile'

/** Must run before `app.whenReady()`. */
export function registerAssetScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: IMAGE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  ])
}

export function registerAssetProtocol(): void {
  protocol.handle(IMAGE_SCHEME, async (request) => {
    try {
      const url = new URL(request.url)
      const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '')
      const absolute = resolveInside(rel)
      return await net.fetch(pathToFileURL(absolute).toString())
    } catch {
      return new Response('not found', { status: 404 })
    }
  })
}

/**
 * Pull a remote (or inline `data:`) image into the workspace so the note never
 * depends on a URL staying alive.
 */
export async function importImage(url: string): Promise<{ relPath: string }> {
  if (url.startsWith('data:')) {
    const match = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/.exec(url)
    if (!match) throw new Error('malformed data url')
    const mime = match[1] ?? 'image/png'
    const raw = match[2] ? Buffer.from(match[3], 'base64') : Buffer.from(decodeURIComponent(match[3]))
    return saveImage(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), mime)
  }

  if (!/^https?:\/\//i.test(url)) throw new Error(`unsupported image url: ${url}`)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20000)
  try {
    const response = await net.fetch(url, { signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const mime = (response.headers.get('content-type') ?? 'image/png').split(';')[0].trim()
    if (!mime.startsWith('image/')) throw new Error(`not an image: ${mime}`)
    const buffer = await response.arrayBuffer()
    if (buffer.byteLength > 25 * 1024 * 1024) throw new Error('image larger than 25MB')
    return await saveImage(buffer, mime)
  } finally {
    clearTimeout(timer)
  }
}

/** Write a pasted image into `images/`, named by content hash (dedupes). */
export async function saveImage(data: ArrayBuffer, mime: string): Promise<{ relPath: string }> {
  const workspace = currentWorkspace()
  if (!workspace) throw new Error('no workspace open')

  const extension = MIME_TO_EXT[mime] ?? 'png'
  const buffer = Buffer.from(data)
  const hash = createHash('sha1').update(buffer).digest('hex').slice(0, 16)
  const relPath = `images/${hash}.${extension}`
  const absolute = resolveInside(relPath)

  await fs.mkdir(join(workspace.root, 'images'), { recursive: true })
  await fs.writeFile(absolute, buffer)
  return { relPath }
}
