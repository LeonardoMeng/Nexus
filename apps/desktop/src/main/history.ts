import { app } from 'electron'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'

/**
 * Local version history — the safety net that replaces `git` for this stage.
 *
 * Snapshots live outside the workspace (in userData) so the notes folder stays
 * clean and no history ever leaks into a future git repo.
 */

export interface HistoryEntry {
  id: string
  ts: number
  bytes: number
}

const MIN_GAP_MS = 2 * 60 * 1000
const MAX_ENTRIES = 200

function pageKey(relPath: string): string {
  return createHash('sha1').update(relPath).digest('hex').slice(0, 16)
}

function historyDir(relPath: string): string {
  return join(app.getPath('userData'), 'history', pageKey(relPath))
}

function idFromTimestamp(ts: number): string {
  return new Date(ts).toISOString().replace(/[:.]/g, '-')
}

async function readEntries(relPath: string): Promise<HistoryEntry[]> {
  const dir = historyDir(relPath)
  const names = await fs.readdir(dir).catch(() => [] as string[])
  const entries: HistoryEntry[] = []
  for (const name of names) {
    if (!name.endsWith('.md')) continue
    const stat = await fs.stat(join(dir, name)).catch(() => null)
    if (!stat) continue
    entries.push({ id: name, ts: stat.mtimeMs, bytes: stat.size })
  }
  return entries.sort((a, b) => b.ts - a.ts)
}

/**
 * Store `content` as a version of this page. Rapid successive saves fold into
 * the newest snapshot instead of producing a hundred near-identical ones.
 */
export async function snapshot(relPath: string, content: string): Promise<void> {
  if (!content.trim()) return
  const dir = historyDir(relPath)
  await fs.mkdir(dir, { recursive: true })

  const entries = await readEntries(relPath)
  const newest = entries[0]
  if (newest && Date.now() - newest.ts < MIN_GAP_MS) {
    await fs.writeFile(join(dir, newest.id), content, 'utf8')
    return
  }

  const id = `${idFromTimestamp(Date.now())}.md`
  await fs.writeFile(join(dir, id), content, 'utf8')

  const overflow = entries.slice(MAX_ENTRIES - 1)
  await Promise.all(overflow.map((entry) => fs.rm(join(dir, entry.id), { force: true })))
}

export async function listHistory(relPath: string): Promise<HistoryEntry[]> {
  return readEntries(relPath)
}

export async function readHistory(relPath: string, id: string): Promise<string> {
  const safe = id.replace(/[/\\]/g, '')
  return fs.readFile(join(historyDir(relPath), safe), 'utf8')
}
