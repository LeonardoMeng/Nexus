/** The notes port over the open workspace, for the study service. */
import type { PageNode } from '@nl/core'
import {
  createChildPage,
  createFolder,
  createPage,
  readPage,
  readPageRaw,
  savePage,
  scanWorkspace,
  searchPages,
  writePageRaw,
} from '../workspace'
import type { NoteDocument, NotesPort } from './service.ts'

function flatten(nodes: PageNode[], out: PageNode[] = []): PageNode[] {
  for (const node of nodes) {
    out.push(node)
    flatten(node.children, out)
  }
  return out
}

/** Outgoing links: `[text](<path>)`, `[text](path)` (not web, not images) and `[[Title]]`. */
export function linksIn(markdown: string): { text: string; target: string }[] {
  const out: { text: string; target: string }[] = []
  const seen = new Set<string>()
  const add = (text: string, target: string) => {
    const key = target.trim()
    if (!key || seen.has(key)) return
    seen.add(key)
    out.push({ text: text.trim(), target: key })
  }
  for (const m of markdown.matchAll(/(!?)\[([^\]]*)\]\(<([^>]+)>\)|(!?)\[([^\]]*)\]\(([^)\s]+)\)/g)) {
    const image = m[1] || m[4]
    const target = m[3] ?? m[6] ?? ''
    if (image || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) continue
    add(m[2] ?? m[5] ?? '', decodeURI(target))
  }
  for (const m of markdown.matchAll(/\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g)) add(m[1] ?? '', m[1] ?? '')
  return out
}

async function resolve(ref: string): Promise<PageNode | null> {
  const wanted = ref.trim().replace(/\/_index\.md$/, '')
  if (!wanted) return null
  const all = flatten(await scanWorkspace(true))
  const lower = wanted.toLowerCase()
  return (
    all.find((n) => n.relPath === wanted) ??
    all.find((n) => n.relPath === `${wanted}.md`) ??
    all.find((n) => n.title.toLowerCase() === lower) ??
    null
  )
}

export function workspaceNotes(onChanged: (relPaths: string[]) => void): NotesPort {
  return {
    /**
     * The app's own search covers notes only; folder pages hold text too
     * (an `_index.md`), and here they are often the main page of a subject.
     */
    async search(query, limit) {
      const hits = await searchPages(query, limit)
      const needle = query.trim().toLowerCase()
      if (needle) {
        for (const node of flatten(await scanWorkspace())) {
          if (node.type !== 'folder') continue
          const doc = await readPage(node.relPath).catch(() => null)
          if (!doc) continue
          const titleHit = doc.title.toLowerCase().includes(needle)
          const index = doc.markdown.toLowerCase().indexOf(needle)
          if (!titleHit && index < 0) continue
          const start = Math.max(0, index - 40)
          hits.push({
            relPath: node.relPath,
            title: doc.title,
            snippet: index >= 0 ? doc.markdown.slice(start, index + needle.length + 60).replace(/\s+/g, ' ').trim() : '',
            score: titleHit ? 0 : 2,
          })
        }
      }
      return hits
        .sort((a, b) => a.score - b.score || a.title.length - b.title.length)
        .slice(0, limit)
        .map((hit) => ({ relPath: hit.relPath, title: hit.title, snippet: hit.snippet }))
    },

    async read(ref): Promise<NoteDocument | null> {
      const node = await resolve(ref)
      if (!node) return null
      const doc = await readPage(node.relPath)
      return {
        relPath: doc.relPath,
        title: doc.title,
        markdown: doc.markdown,
        frontmatter: doc.frontmatter as Record<string, unknown>,
        links: linksIn(doc.markdown),
      }
    },

    async readRaw(ref) {
      const node = await resolve(ref)
      if (!node || node.relPath === '') return null
      return readPageRaw(node.relPath)
    },

    async writeRaw(relPath, text) {
      await writePageRaw(relPath, text)
      onChanged([relPath])
    },

    async write({ title, content, mode, parent }) {
      if (mode === 'append') {
        const node = await resolve(title)
        if (!node) throw new Error(`no note called "${title}" to append to`)
        const doc = await readPage(node.relPath)
        const markdown = `${doc.markdown.replace(/\s*$/, '')}\n\n${content.trim()}\n`
        await savePage(node.relPath, { frontmatter: doc.frontmatter, markdown })
        onChanged([node.relPath])
        return { relPath: node.relPath, created: false }
      }

      let parentRel: string | null = null
      if (parent?.trim()) {
        const found = await resolve(parent)
        // A missing parent folder is created at the root (Study Sessions).
        parentRel = found ? found.relPath : (await createFolder(null, parent.trim())).relPath
      }
      const node = parentRel ? (await createChildPage(parentRel, title)).node : await createPage(null, title)
      const doc = await readPage(node.relPath)
      await savePage(node.relPath, { frontmatter: doc.frontmatter, markdown: content })
      onChanged([node.relPath])
      return { relPath: node.relPath, created: true }
    },
  }
}
