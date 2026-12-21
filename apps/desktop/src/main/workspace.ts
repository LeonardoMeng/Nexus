import { shell } from 'electron'
import { accessSync, promises as fs } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { homedir } from 'node:os'
import { readHistory, snapshot } from './history'
import { noteSelfWrite } from './watcher'
import {
  FOLDER_INDEX,
  extractHeadings,
  extractStructure,
  orderBetween,
  parseDocument,
  serializeDocument,
  slugify,
  sortPages,
  type PageFrontmatter,
  type PageNode,
} from '@nl/core'

export interface WorkspaceInfo {
  root: string
  name: string
  pages: PageNode[]
}

export interface PageDocument {
  relPath: string
  title: string
  frontmatter: PageFrontmatter
  markdown: string
  mtime: number
}

export interface SearchHit {
  relPath: string
  title: string
  icon?: string
  snippet: string
  score: number
}

let root: string | null = null
let cachedPages: PageNode[] | null = null
let cachedAt = 0

// `images` holds pasted pictures, not notes — it must never show up as a page.
const IGNORED = new Set(['node_modules', '.git', '.cache', 'out', 'dist', 'images'])
const HEAD_BYTES = 8192

// ---------------------------------------------------------------- path safety

/**
 * The open workspace, or the home directory when none is open yet. Used by
 * features that must not create a workspace as a side effect.
 */
export function currentRoot(): string {
  try {
    return requireRoot()
  } catch {
    return homedir()
  }
}

function requireRoot(): string {
  if (!root) throw new Error('no workspace open')
  return root
}

/** Resolve a workspace-relative path and refuse anything that escapes it. */
export function resolveInside(relPath: string): string {
  const base = requireRoot()
  const target = resolve(base, relPath)
  const rel = relative(base, target)
  if (rel.startsWith('..') || rel.split(sep).includes('..')) {
    throw new Error(`path escapes workspace: ${relPath}`)
  }
  return target
}

function toRel(absPath: string): string {
  return relative(requireRoot(), absPath).split(sep).join('/')
}

// ------------------------------------------------------------------- scanning

async function readHead(absPath: string, bytes = HEAD_BYTES): Promise<string> {
  const handle = await fs.open(absPath, 'r')
  try {
    const buffer = Buffer.alloc(bytes)
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0)
    return buffer.subarray(0, bytesRead).toString('utf8')
  } finally {
    await handle.close()
  }
}

async function readFileMeta(
  absPath: string,
): Promise<{ title?: string; icon?: string; order?: number; mtime: number }> {
  const [head, stat] = await Promise.all([readHead(absPath), fs.stat(absPath)])
  const { frontmatter } = parseDocument(head)
  return {
    title: typeof frontmatter.title === 'string' ? frontmatter.title : undefined,
    icon: typeof frontmatter.icon === 'string' ? frontmatter.icon : undefined,
    order: typeof frontmatter.order === 'number' ? frontmatter.order : undefined,
    mtime: stat.mtimeMs,
  }
}

/** Every markdown file in the workspace, skipping assets and hidden dirs. */
async function listMarkdownFiles(dir: string, out: string[] = []): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (entry.name.startsWith('.') || IGNORED.has(entry.name) || entry.name === 'images') continue
    const abs = join(dir, entry.name)
    if (entry.isDirectory()) await listMarkdownFiles(abs, out)
    else if (entry.name.toLowerCase().endsWith('.md')) out.push(abs)
  }
  return out
}

/**
 * Keep links valid when a page moves.
 *
 * A subpage is nested in the sidebar by the link that points at it, so a stale
 * href silently drops the hierarchy — that is the whole reason this exists.
 */
/** Destination syntax for a rewritten link: spaced paths need `<>`. */
function destinationFor(rel: string, wrapped: boolean): string {
  return wrapped || /[\s()<>]/.test(rel) ? `<${rel}>` : rel
}

/**
 * Rewrite links when a folder is renamed: both the folder's own page link and
 * every link that points inside it.
 */
async function rewritePrefix(
  oldRel: string,
  newRel: string,
  oldTitle: string,
  newTitle: string,
): Promise<void> {
  const base = root
  if (!base || oldRel === newRel) return

  const forms = (rel: string): string[] => {
    const encoded = encodeURI(rel)
    const list = [rel, `<${rel}>`]
    if (encoded !== rel) list.push(encoded, `<${encoded}>`)
    return list
  }

  for (const abs of await listMarkdownFiles(base)) {
    const text = await fs.readFile(abs, 'utf8').catch(() => '')
    if (!text || !text.includes(oldRel)) continue

    let next = text
    for (const form of forms(oldRel)) {
      const wrapped = form.startsWith('<')
      const replacement = destinationFor(newRel, wrapped)
      next = next.split(`](${form}/`).join(`](${replacement}/`)
      next = next.split(`](${form})`).join(`](${replacement})`)
    }

    // The folder's own link carried its old name as text.
    if (oldTitle && oldTitle !== newTitle) {
      for (const form of forms(newRel)) {
        next = next
          .split(`[${oldTitle}](${form})`)
          .join(`[${newTitle}](${form})`)
          .split(`[📄 ${oldTitle}](${form})`)
          .join(`[📄 ${newTitle}](${form})`)
      }
    }
    if (next !== text) await atomicWrite(abs, next)
  }
}

async function rewriteLinks(
  oldRel: string,
  newRel: string,
  oldTitle: string,
  newTitle: string,
): Promise<void> {
  const base = root
  if (!base || oldRel === newRel) return

  // A destination containing spaces is written as `<path>` (CommonMark), which
  // is exactly what our own serialiser does — both forms must be rewritten or
  // the link silently keeps pointing at the old file.
  const targets = (rel: string): string[] => {
    const encoded = encodeURI(rel)
    const list = new Set<string>([rel, ` <${rel}>`])
    // Include the angle-bracket form without the leading space for in-place
    // replacement below.
    list.add(`<${rel}>`)
    if (encoded !== rel) {
      list.add(encoded)
      list.add(`<${encoded}>`)
    }
    return Array.from(list)
  }

  for (const abs of await listMarkdownFiles(base)) {
    const text = await fs.readFile(abs, 'utf8').catch(() => '')
    if (!text || !text.includes(oldRel)) continue

    // The new destination needs the same form the serialiser would write:
    // a path with spaces or brackets must be wrapped in `<>`, otherwise the
    // rewritten line is not a link any more and the editor shows raw Markdown.
    const needsAngle = /[\s()<>]/.test(newRel)
    const destination = (wrapped: boolean): string =>
      wrapped || needsAngle ? `<${newRel}>` : newRel

    let next = text
    for (const target of targets(oldRel)) {
      const replacement = destination(target.startsWith('<'))
      next = next.split(`](${target})`).join(`](${replacement})`)
    }

    // Refresh the auto-generated label ("📄 Untitled") as well, but never touch
    // custom link text.
    if (oldTitle !== newTitle) {
      for (const target of targets(newRel)) {
        next = next
          .split(`[${oldTitle}](${target})`)
          .join(`[${newTitle}](${target})`)
          .split(`[📄 ${oldTitle}](${target})`)
          .join(`[📄 ${newTitle}](${target})`)
      }
    }

    if (next !== text) await atomicWrite(abs, next)
  }
}

async function scanDirectory(absDir: string, relDir: string): Promise<PageNode[]> {
  const entries = await fs.readdir(absDir, { withFileTypes: true })
  const nodes: PageNode[] = []

  for (const entry of entries) {
    if (entry.name.startsWith('.') || IGNORED.has(entry.name)) continue
    const abs = join(absDir, entry.name)
    const rel = relDir ? `${relDir}/${entry.name}` : entry.name

    if (entry.isDirectory()) {
      const indexAbs = join(abs, FOLDER_INDEX)
      const meta = await readFileMeta(indexAbs).catch(() => null)
      const children = await scanDirectory(abs, rel)
      nodes.push({
        relPath: rel,
        title: meta?.title ?? entry.name,
        icon: meta?.icon,
        type: 'folder',
        order: meta?.order ?? 0,
        mtime: meta?.mtime ?? 0,
        children,
      })
      continue
    }

    if (!entry.isDirectory() && entry.name.toLowerCase().endsWith('.md')) {
      if (entry.name === FOLDER_INDEX) continue
      const meta = await readFileMeta(abs).catch(() => null)
      if (!meta) continue
      nodes.push({
        relPath: rel,
        title: meta.title ?? basename(entry.name, '.md'),
        icon: meta.icon,
        type: 'note',
        order: meta.order ?? 0,
        mtime: meta.mtime,
        children: [],
      })
    }
  }

  return sortPages(nodes)
}

export function invalidateCache(): void {
  cachedPages = null
  cachedAt = 0
}

export async function scanWorkspace(force = false): Promise<PageNode[]> {
  const base = requireRoot()
  if (!force && cachedPages && Date.now() - cachedAt < 1500) return cachedPages
  const pages = await scanDirectory(base, '')
  cachedPages = pages
  cachedAt = Date.now()
  return pages
}

export async function initWorkspace(dir: string): Promise<WorkspaceInfo> {
  const abs = resolve(dir)
  const stat = await fs.stat(abs).catch(() => null)
  if (!stat?.isDirectory()) throw new Error(`not a directory: ${dir}`)
  root = abs
  invalidateCache()
  const pages = await scanWorkspace(true)
  return { root: abs, name: basename(abs), pages }
}

export function currentWorkspace(): { root: string; name: string } | null {
  if (!root) return null
  return { root, name: basename(root) }
}

// ---------------------------------------------------------------- page access

/** A folder page's content lives in `<folder>/_index.md`; notes are their own file. */
async function pageFile(relPath: string): Promise<{ abs: string; isFolder: boolean }> {
  const abs = resolveInside(relPath)
  const stat = await fs.stat(abs)
  return stat.isDirectory() ? { abs: join(abs, FOLDER_INDEX), isFolder: true } : { abs, isFolder: false }
}

export async function readPage(relPath: string): Promise<PageDocument> {
  const { abs, isFolder } = await pageFile(relPath)
  const source = await fs.readFile(abs, 'utf8').catch(() => '')
  const stat = await fs.stat(abs).catch(() => null)
  const { frontmatter, body } = parseDocument(source)
  const fallbackTitle = isFolder ? basename(relPath) : basename(relPath, '.md')
  return {
    relPath,
    title: typeof frontmatter.title === 'string' ? frontmatter.title : fallbackTitle,
    frontmatter,
    markdown: body,
    mtime: stat?.mtimeMs ?? Date.now(),
  }
}

/** Write via temp file + rename so a crash can never leave a half-written page. */
async function atomicWrite(absPath: string, contents: string): Promise<void> {
  const tmp = `${absPath}.tmp-${process.pid}-${Date.now()}`
  noteSelfWrite(absPath, contents)
  await fs.writeFile(tmp, contents, 'utf8')
  await fs.rename(tmp, absPath)
}

export async function savePage(
  relPath: string,
  document: { frontmatter: PageFrontmatter; markdown: string },
): Promise<{ mtime: number }> {
  const { abs } = await pageFile(relPath)
  const now = new Date().toISOString()
  const frontmatter: PageFrontmatter = { ...document.frontmatter, updated: now }
  const next = serializeDocument(frontmatter, document.markdown)

  // Keep the outgoing version around before overwriting it.
  const previous = await fs.readFile(abs, 'utf8').catch(() => '')
  if (previous && previous !== next) {
    await snapshot(relPath, previous).catch((error) => console.error('[history]', error))
  }

  await atomicWrite(abs, next)
  const stat = await fs.stat(abs)
  invalidateCache()
  return { mtime: stat.mtimeMs }
}

async function siblingOrders(absDir: string, excludeRel?: string): Promise<number[]> {
  const nodes = await scanDirectory(absDir, '')
  return nodes
    .filter((node) => (excludeRel ? node.relPath !== excludeRel : true))
    .map((node) => node.order)
    .sort((a, b) => a - b)
}

function uniqueName(absDir: string, base: string, ext = '.md'): string {
  let candidate = `${base}${ext}`
  let counter = 2
  // Synchronous existence check is fine here: createPage is user-driven.
  while (true) {
    try {
      accessSync(join(absDir, candidate))
      candidate = `${base} ${counter}${ext}`
      counter += 1
    } catch {
      return candidate
    }
  }
}

export async function createPage(
  parentRelPath: string | null,
  title: string,
): Promise<PageNode> {
  const parentAbs = parentRelPath ? resolveInside(parentRelPath) : requireRoot()
  const parentStat = await fs.stat(parentAbs)
  const dirAbs = parentStat.isDirectory() ? parentAbs : dirname(parentAbs)
  const name = uniqueName(dirAbs, slugify(title))
  const abs = join(dirAbs, name)
  const now = new Date().toISOString()
  const orders = await siblingOrders(dirAbs)
  const order = orderBetween(orders.at(-1), undefined)
  await atomicWrite(
    abs,
    serializeDocument(
      { title, created: now, updated: now, order },
      '',
    ),
  )
  invalidateCache()
  return {
    relPath: toRel(abs),
    title,
    type: 'note',
    order,
    mtime: Date.now(),
    children: [],
  }
}

/**
 * Rename a page. The title is authoritative, so a note's file name follows it —
 * that is why a page created as "Untitled" ends up as `My page.md` once named.
 * Folders keep their directory name (renaming would move every child path).
 * Returns the (possibly new) workspace-relative path.
 */
/**
 * Create a page inside another page.
 *
 * A note becomes a folder page on demand (`X.md` → `X/_index.md`), because only
 * directories can hold children — that is the one structural rule of this format.
 */
/**
 * Create a folder from the tree. Every folder carries an `_index.md`, so it
 * behaves exactly like a folder that grew out of a page: it can be opened,
 * renamed and receive sub-pages.
 */
export async function createFolder(
  parentRelPath: string | null,
  title: string,
): Promise<PageNode> {
  const parentRel = (parentRelPath ?? '').replace(/(^|\/)_index\.md$/, '')
  const parentAbs = parentRel ? resolveInside(parentRel) : requireRoot()
  await fs.mkdir(parentAbs, { recursive: true })

  // Folders carry no extension; the index file inside them does.
  const name = uniqueName(parentAbs, slugify(title || 'Untitled'), '')
  const dirAbs = join(parentAbs, name)
  await fs.mkdir(dirAbs, { recursive: true })

  const now = new Date().toISOString()
  const orders = await siblingOrders(parentAbs)
  const order = orderBetween(orders.at(-1), undefined)
  await atomicWrite(
    join(dirAbs, FOLDER_INDEX),
    serializeDocument({ title: title || 'Untitled', created: now, updated: now, order }, ''),
  )

  invalidateCache()
  const relPath = parentRel ? `${parentRel}/${name}` : name
  return {
    relPath,
    title: title || 'Untitled',
    type: 'folder',
    order,
    mtime: Date.now(),
    children: [],
  }
}

export async function createChildPage(
  parentRelPath: string,
  title: string,
): Promise<{ node: PageNode; parentRelPath: string }> {
  // A folder page opened by its file path (`X/_index.md`) must act as the
  // folder `X`; otherwise the index file gets converted into a sub-folder.
  const parentRel = parentRelPath.replace(/(^|\/)_index\.md$/, '')
  const parentAbs = resolveInside(parentRel)
  const stat = await fs.stat(parentAbs)
  let dirAbs: string

  if (stat.isDirectory()) {
    dirAbs = parentAbs
  } else {
    const folderName = basename(parentAbs, '.md')
    dirAbs = join(dirname(parentAbs), folderName)
    await fs.mkdir(dirAbs, { recursive: true })
    await fs.rename(parentAbs, join(dirAbs, FOLDER_INDEX))
    // Everything that pointed at `X.md` must now point at the folder `X`,
    // otherwise the heading that links to this page stops resolving and the
    // page shows up a second time as a standalone row.
    await rewriteLinks(
      toRel(join(dirname(parentAbs), `${folderName}.md`)),
      toRel(dirAbs),
      '',
      '',
    )
  }

  const name = uniqueName(dirAbs, slugify(title || 'Untitled'))
  const abs = join(dirAbs, name)
  const now = new Date().toISOString()
  const orders = await siblingOrders(dirAbs)
  const order = orderBetween(orders.at(-1), undefined)
  await atomicWrite(abs, serializeDocument({ title, created: now, updated: now, order }, ''))

  // A page that already outlines its sub-pages (headings that link to them)
  // should list the new one too, otherwise it shows up detached at the bottom
  // of the section instead of among its siblings.
  const indexAbs = join(dirAbs, FOLDER_INDEX)
  const indexText = await fs.readFile(indexAbs, 'utf8').catch(() => '')
  if (/^(#{1,6})\s/m.test(indexText)) {
    const childRel = toRel(abs)
    const link = `## 📄 [${title}](<${childRel}>)`
    await atomicWrite(indexAbs, `${indexText.replace(/\s*$/, '')}\n\n${link}\n`)
    invalidateCache()
  }

  invalidateCache()

  return {
    node: { relPath: toRel(abs), title, type: 'note', order, mtime: Date.now(), children: [] },
    parentRelPath: toRel(dirAbs),
  }
}

export async function renamePage(
  relPath: string,
  title: string,
): Promise<{ relPath: string }> {
  // A folder page may be addressed by its index file; renaming must move the
  // directory, never the `_index.md` inside it.
  const normalised = relPath.replace(/(^|\/)_index\.md$/, '')
  const abs = resolveInside(normalised)
  const stat = await fs.stat(abs)
  const now = new Date().toISOString()
  const previousTitle = parseDocument(
    stat.isDirectory()
      ? await fs.readFile(join(abs, FOLDER_INDEX), 'utf8').catch(() => '')
      : await fs.readFile(abs, 'utf8'),
  ).frontmatter.title

  if (stat.isDirectory()) {
    const indexAbs = join(abs, FOLDER_INDEX)
    const existing = await fs.readFile(indexAbs, 'utf8').catch(() => '')
    const { frontmatter, body } = parseDocument(existing)
    await atomicWrite(
      indexAbs,
      serializeDocument({ ...frontmatter, title, updated: now }, body),
    )

    // A folder's name is its path, so renaming means moving the directory —
    // otherwise the sidebar says "Mathematics" and disk still says "New folder".
    const wanted = slugify(title)
    const current = basename(abs)
    if (wanted && wanted !== current) {
      const parentAbs = dirname(abs)
      const nextName = uniqueName(parentAbs, wanted, '')
      const nextAbs = join(parentAbs, nextName)
      const oldRel = toRel(abs)
      await fs.rename(abs, nextAbs)
      const newRel = toRel(nextAbs)
      await rewritePrefix(oldRel, newRel, previousTitle ?? '', title)
      invalidateCache()
      return { relPath: newRel }
    }

    invalidateCache()
    return { relPath }
  }

  const { frontmatter, body } = parseDocument(await fs.readFile(abs, 'utf8'))
  const wanted = `${slugify(title)}.md`
  const current = basename(abs)

  if (wanted === current) {
    await atomicWrite(abs, serializeDocument({ ...frontmatter, title, updated: now }, body))
    invalidateCache()
    return { relPath }
  }

  // Title first, file name second: at no point does the file exist with the
  // old title under the new name (a watcher scan in between would show that).
  const oldTitle =
    typeof frontmatter.title === 'string' ? frontmatter.title : basename(abs, '.md')

  await atomicWrite(abs, serializeDocument({ ...frontmatter, title, updated: now }, body))
  const name = uniqueName(dirname(abs), slugify(title))
  const nextAbs = join(dirname(abs), name)
  await fs.rename(abs, nextAbs)

  await rewriteLinks(normalised, toRel(nextAbs), oldTitle, title).catch((error) =>
    console.error('[links]', error),
  )

  invalidateCache()
  return { relPath: toRel(nextAbs) }
}

export async function trashPage(relPath: string): Promise<void> {
  const abs = resolveInside(relPath)
  try {
    await shell.trashItem(abs)
  } catch {
    // No OS trash available (containers, some Linux setups): keep the page in a
    // hidden folder inside the workspace instead of destroying it.
    const trashDir = join(requireRoot(), '.notion-lite', 'trash')
    await fs.mkdir(trashDir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    await fs.rename(abs, join(trashDir, `${stamp}-${basename(abs)}`))
  }
  invalidateCache()
}

async function writeOrder(absPath: string, order: number): Promise<void> {
  const stat = await fs.stat(absPath)
  if (stat.isDirectory()) {
    const indexAbs = join(absPath, FOLDER_INDEX)
    const existing = await fs.readFile(indexAbs, 'utf8').catch(() => '')
    const { frontmatter, body } = parseDocument(existing)
    await atomicWrite(
      indexAbs,
      serializeDocument(
        { ...frontmatter, title: frontmatter.title ?? basename(absPath), order, updated: new Date().toISOString() },
        body,
      ),
    )
    return
  }
  const { frontmatter, body } = parseDocument(await fs.readFile(absPath, 'utf8'))
  await atomicWrite(absPath, serializeDocument({ ...frontmatter, order }, body))
}

/**
 * Move a page to `newParent` at `index` among its siblings.
 * Uses fractional ordering so a move rewrites exactly one file.
 */
export async function movePage(
  relPath: string,
  newParentRel: string | null,
  index: number,
): Promise<void> {
  const base = requireRoot()
  const sourceAbs = resolveInside(relPath)
  const targetDirAbs = newParentRel ? resolveInside(newParentRel) : base

  if (newParentRel && (newParentRel === relPath || newParentRel.startsWith(`${relPath}/`))) {
    throw new Error('cannot move a page into itself')
  }

  const targetDirStat = await fs.stat(targetDirAbs)
  if (!targetDirStat.isDirectory()) throw new Error('target is not a folder')

  const destAbs = join(targetDirAbs, basename(sourceAbs))
  const siblings = (await scanDirectory(targetDirAbs, '')).filter(
    (node) => node.relPath !== basename(sourceAbs) && node.relPath !== relPath,
  )
  const orders = siblings.map((node) => node.order)
  const clamped = Math.max(0, Math.min(index, siblings.length))
  const order = orderBetween(orders[clamped - 1], orders[clamped])

  if (resolve(destAbs) !== resolve(sourceAbs)) {
    await fs.rename(sourceAbs, destAbs)
  }
  await writeOrder(destAbs, order)
  invalidateCache()
}

export async function readPageOutline(relPath: string) {
  const document = await readPage(relPath)
  return extractHeadings(document.markdown)
}

export async function readPageStructure(relPath: string) {
  const document = await readPage(relPath)
  return extractStructure(document.markdown)
}

/** Put a stored version back on disk (snapshotting the current one first). */
export async function restoreVersion(relPath: string, id: string): Promise<void> {
  const { abs } = await pageFile(relPath)
  const content = await readHistory(relPath, id)
  const current = await fs.readFile(abs, 'utf8').catch(() => '')
  if (current) await snapshot(relPath, current).catch(() => {})
  await atomicWrite(abs, content)
  invalidateCache()
}

/** A page's file exactly as it is on disk, frontmatter included. */
export async function readPageRaw(relPath: string): Promise<{ relPath: string; text: string }> {
  const { abs } = await pageFile(relPath)
  return { relPath, text: await fs.readFile(abs, 'utf8') }
}

/**
 * Write a page's file exactly as given: no frontmatter rewrite, so a local
 * edit leaves every other byte alone. Snapshots the current version first.
 */
export async function writePageRaw(relPath: string, text: string): Promise<void> {
  const { abs } = await pageFile(relPath)
  const current = await fs.readFile(abs, 'utf8').catch(() => '')
  if (current && current !== text) await snapshot(relPath, current).catch((error) => console.error('[history]', error))
  await atomicWrite(abs, text)
  invalidateCache()
}

// -------------------------------------------------------------------- search

export async function searchPages(query: string, limit = 40): Promise<SearchHit[]> {
  const pages = await scanWorkspace()
  const flat: PageNode[] = []
  const walk = (nodes: PageNode[]) => {
    for (const node of nodes) {
      if (node.type === 'note') flat.push(node)
      walk(node.children)
    }
  }
  walk(pages)

  const needle = query.trim().toLowerCase()
  if (!needle) {
    return flat.slice(0, limit).map((node) => ({
      relPath: node.relPath,
      title: node.title,
      icon: node.icon,
      snippet: '',
      score: 0,
    }))
  }

  const hits: SearchHit[] = []
  for (const node of flat) {
    const titleHit = node.title.toLowerCase().includes(needle)
    let snippet = ''
    let bodyHit = false

    if (!titleHit) {
      const abs = resolveInside(node.relPath)
      const stat = await fs.stat(abs).catch(() => null)
      if (!stat || stat.size > 512 * 1024) continue
      const { body } = parseDocument(await fs.readFile(abs, 'utf8').catch(() => ''))
      const lower = body.toLowerCase()
      const index = lower.indexOf(needle)
      if (index >= 0) {
        bodyHit = true
        const start = Math.max(0, index - 40)
        snippet = body.slice(start, index + needle.length + 60).replace(/\s+/g, ' ').trim()
      }
    }

    if (!titleHit && !bodyHit) continue
    hits.push({
      relPath: node.relPath,
      title: node.title,
      icon: node.icon,
      snippet,
      score: titleHit ? (node.title.toLowerCase().startsWith(needle) ? 0 : 1) : 2,
    })
  }

  return hits.sort((a, b) => a.score - b.score || a.title.length - b.title.length).slice(0, limit)
}
