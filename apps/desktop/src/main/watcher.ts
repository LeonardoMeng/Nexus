import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { watch, type FSWatcher } from 'node:fs'
import { basename, join } from 'node:path'

/**
 * Watches the workspace for changes made outside the app (vim, git pull,
 * Finder) and reports them in debounced batches.
 *
 * Our own saves also trigger the watcher. Instead of a time window (which drops
 * genuine external writes that happen right after a save), we remember a hash
 * of what we wrote and only ignore events whose file still matches it.
 */

const IGNORED = [/\/\.git\//, /\/node_modules\//, /\/\.notion-lite\//, /\.tmp-\d+-\d+$/]

const selfHashes = new Map<string, string>()

export function noteSelfWrite(absPath: string, content: string): void {
  selfHashes.set(absPath, createHash('sha1').update(content).digest('hex'))
  if (selfHashes.size > 1000) {
    const oldest = selfHashes.keys().next().value
    if (oldest) selfHashes.delete(oldest)
  }
}

async function isOwnEcho(absPath: string): Promise<boolean> {
  const expected = selfHashes.get(absPath)
  if (!expected) return false
  try {
    const content = await fs.readFile(absPath, 'utf8')
    if (createHash('sha1').update(content).digest('hex') === expected) return true
  } catch {
    // file may have been deleted by the user — fall through
  }
  selfHashes.delete(absPath)
  return false
}

let watcher: FSWatcher | null = null
let timer: NodeJS.Timeout | null = null
let pending = new Set<string>()

export function startWatching(root: string, onChange: (paths: string[]) => void): void {
  stopWatching()
  try {
    watcher = watch(root, { recursive: true }, (_event, filename) => {
      if (!filename) return
      const name = String(filename)
      if (IGNORED.some((pattern) => pattern.test(`/${name}`))) return
      if (basename(name).startsWith('.')) return

      pending.add(name)
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        const batch = Array.from(pending)
        pending = new Set()
        timer = null
        void filterEchoes(root, batch).then((paths) => {
          if (paths.length > 0) onChange(paths)
        })
      }, 180)
    })
  } catch (error) {
    console.error('[watch] failed to start', error)
  }
}

async function filterEchoes(root: string, paths: string[]): Promise<string[]> {
  const real: string[] = []
  for (const path of paths) {
    if (!(await isOwnEcho(join(root, path)))) real.push(path)
  }
  return real
}

export function stopWatching(): void {
  watcher?.close()
  watcher = null
  if (timer) clearTimeout(timer)
  timer = null
  pending = new Set()
  selfHashes.clear()
}
