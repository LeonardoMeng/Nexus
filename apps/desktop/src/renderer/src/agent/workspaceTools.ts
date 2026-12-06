import type { PluginHostApi } from '../plugins/types'
import { truncate } from './context.ts'
import type { AgentTool } from './types.ts'

const str = (value: unknown, name: string): string => {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`"${name}" is required`)
  return value.trim()
}

type PageLike = { relPath: string; title: string; children?: PageLike[] }

function flatten(pages: PageLike[], out: { relPath: string; title: string }[] = []) {
  for (const page of pages) {
    out.push({ relPath: page.relPath, title: page.title })
    if (page.children?.length) flatten(page.children, out)
  }
  return out
}

/** Read-only tools over the notes. None of them can change a file. */
export function workspaceTools(workspace: PluginHostApi['workspace']): AgentTool[] {
  return [
    {
      name: 'list_pages',
      kind: 'read',
      description: 'List the pages of the workspace (path and title).',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      run: async () => flatten(await workspace.pages()).slice(0, 300),
    },
    {
      name: 'read_page',
      kind: 'read',
      description: 'Read the markdown of one page by its path.',
      parameters: {
        type: 'object',
        properties: { relPath: { type: 'string', description: 'Page path, e.g. "Git.md"' } },
        required: ['relPath'],
      },
      run: async (input) => {
        const page = await workspace.read(str(input.relPath, 'relPath'))
        return { title: page.title, markdown: truncate(page.markdown, 12000) }
      },
    },
    {
      name: 'page_outline',
      kind: 'read',
      description: 'The H1–H3 headings of one page.',
      parameters: {
        type: 'object',
        properties: { relPath: { type: 'string' } },
        required: ['relPath'],
      },
      run: async (input) => workspace.outline(str(input.relPath, 'relPath')),
    },
    {
      name: 'search_notes',
      kind: 'read',
      description: 'Full-text search over all notes; returns the best matches with a snippet.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string' } },
        required: ['query'],
      },
      run: async (input) =>
        (await workspace.search(str(input.query, 'query')))
          .slice(0, 10)
          .map(({ relPath, title, snippet }) => ({ relPath, title, snippet })),
    },
  ]
}
