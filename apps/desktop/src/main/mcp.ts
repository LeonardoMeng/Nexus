/**
 * Nexus's MCP service: notes and learning state for any AI client, served
 * from inside the app process so it reads and writes the same files the app
 * does. The app must be open for it to answer.
 *
 * Streamable HTTP on 127.0.0.1 only, stateless (a fresh server per request).
 * Every request needs the bearer token from `~/.nexus/mcp.json`, and requests
 * from web pages (anything with an Origin header) are refused, so a page in a
 * browser cannot reach your notes through localhost.
 */
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import { currentWorkspace } from './workspace'
import { gitCommit, gitDiff, gitStatus } from './git'
import { readUser } from './user'
import { workspaceNotes } from './study/notes.ts'
import { StudyService } from './study/service.ts'
import { StudyStore } from './study/store.ts'
import { BLOOM_LEVELS, MODES, OUTCOMES } from './study/types.ts'

const DEFAULT_PORT = 47821
const MAX_BODY = 4 * 1024 * 1024

interface McpConfig {
  url: string
  token: string
}

function configPath(): string {
  return process.env.NL_MCP_CONFIG ?? join(homedir(), '.nexus', 'mcp.json')
}

/** The token is made once and kept, so clients stay configured across restarts. */
async function loadConfig(port: number): Promise<McpConfig> {
  let token = ''
  try {
    const stored = JSON.parse(await readFile(configPath(), 'utf8')) as Partial<McpConfig>
    if (typeof stored.token === 'string' && stored.token.length >= 32) token = stored.token
  } catch {
    // first run
  }
  const config = { url: `http://127.0.0.1:${port}/mcp`, token: token || randomBytes(24).toString('hex') }
  await mkdir(dirname(configPath()), { recursive: true })
  await writeFile(configPath(), `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 })
  return config
}

let cached: { key: string; service: StudyService } | null = null

/** One service per open workspace and person. */
async function studyService(onChanged: (paths: string[]) => void): Promise<StudyService> {
  const workspace = currentWorkspace()
  if (!workspace) throw new Error('No workspace is open in Nexus.')
  const user = await readUser()
  const key = `${workspace.root}\n${user.id}`
  if (cached?.key !== key) {
    const store = new StudyStore({
      root: workspace.root,
      userId: user.id,
      legacyLearnerDir: process.env.NL_LEARNER_ROOT,
      legacyLearnDir: process.env.NL_PLUGIN_ROOT ? join(process.env.NL_PLUGIN_ROOT, 'learn') : undefined,
    })
    const imported = await store.init()
    if (imported.imported) console.log('[mcp] seeded study data from Learn:', imported.imported)
    cached = { key, service: new StudyService(store, workspaceNotes(onChanged)) }
  }
  return cached.service
}

function json(value: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] }
}

function failure(error: unknown) {
  return { isError: true, content: [{ type: 'text' as const, text: error instanceof Error ? error.message : String(error) }] }
}

function buildServer(service: () => Promise<StudyService>): McpServer {
  const server = new McpServer(
    { name: 'nexus', version: '0.1.0' },
    {
      instructions:
        'Nexus is the learner\'s local notes app and knowledge base. Use the note tools to read and write their ' +
        'notes. For a learning conversation: get_learning_context, start_session, one record_probe per question ' +
        'asked, end_session. Nexus computes mastery from the probes; never invent scores.',
    },
  )

  const tool = <T,>(run: (s: StudyService) => Promise<T>) =>
    service()
      .then(run)
      .then(json, failure)

  // -- notes ---------------------------------------------------------------------

  server.registerTool(
    'search_notes',
    {
      description: 'Search the knowledge base by title and text.',
      inputSchema: { query: z.string(), limit: z.number().int().optional() },
      annotations: { readOnlyHint: true },
    },
    ({ query, limit }) => tool((s) => s.searchNotes(query, limit ?? 10)),
  )

  server.registerTool(
    'read_note',
    {
      description: 'Read one note (markdown, frontmatter) and the notes it links to.',
      inputSchema: {
        note_id: z.string().optional().describe('Workspace-relative path, as returned by search_notes'),
        title: z.string().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ note_id, title }) =>
      tool(async (s) => {
        const ref = note_id ?? title
        if (!ref) throw new Error('give note_id or title')
        const doc = await s.readNote(ref)
        if (!doc) throw new Error(`no note "${ref}"`)
        return doc
      }),
  )

  server.registerTool(
    'write_note',
    {
      description:
        'Create a note, or append to an existing one (by title or path). Use it to write conclusions of a ' +
        'conversation back into the knowledge base. Creating under a parent whose page lists its sub-pages as ' +
        'headings also adds a link heading for the new note there, as the app itself does.',
      inputSchema: {
        title: z.string().describe('Title of the new note, or title/path of the note to append to'),
        content: z.string().describe('Markdown'),
        mode: z.enum(['create', 'append']),
        parent: z.string().optional().describe('For create: title or path of the parent page'),
      },
    },
    (input) => tool((s) => s.writeNote(input)),
  )

  const edit = z.discriminatedUnion('op', [
    z.object({ op: z.literal('replace'), find: z.string().describe('Exact text, unique in the note'), text: z.string() }),
    z.object({ op: z.literal('insert_after'), anchor: z.string().describe('Exact text, unique in the note'), text: z.string() }),
    z.object({ op: z.literal('insert_before'), anchor: z.string().describe('Exact text, unique in the note'), text: z.string() }),
    z.object({ op: z.literal('append_to_section'), heading: z.string().describe('Heading text, without #'), text: z.string() }),
  ])

  server.registerTool(
    'edit_note',
    {
      description:
        'Make small, local changes to an existing note without disturbing anything else: every byte outside ' +
        'the edits stays as it was, frontmatter included. Read the note first and write the new text in the ' +
        'note\'s own style (its heading levels, list markers, emphasis, link forms, callouts, spacing, language). ' +
        'Inserted text goes in verbatim as whole lines; add a leading empty line yourself if the note separates ' +
        'blocks with one. Without apply it only returns a preview and a base_hash: show the preview to the ' +
        'learner, and only after they agree call again with apply: true and that base_hash.',
      inputSchema: {
        note_id: z.string().optional().describe('Workspace-relative path'),
        title: z.string().optional(),
        edits: z.array(edit).min(1),
        apply: z.boolean().optional(),
        base_hash: z.string().optional().describe('From the preview; required with apply'),
      },
    },
    ({ note_id, title, edits, apply, base_hash }) =>
      tool((s) => {
        const ref = note_id ?? title
        if (!ref) throw new Error('give note_id or title')
        return s.editNote({ ref, edits, apply, baseHash: base_hash })
      }),
  )

  // -- git (the app's own commit; never pushes) ---------------------------------

  server.registerTool(
    'git_status',
    {
      description:
        'Whether the notes are in git, the branch, and which files changed. With diff: true also returns what ' +
        'would be committed for the given paths (all changes when none are given).',
      inputSchema: {
        diff: z.boolean().optional(),
        paths: z.array(z.string()).optional().describe('Workspace-relative paths to diff'),
      },
      annotations: { readOnlyHint: true },
    },
    ({ diff, paths }) =>
      tool(async () => {
        const status = await gitStatus()
        if (!status.isRepo) {
          return { is_repo: false, message: status.nested ? `The notes sit inside another repository (${status.nested}).` : 'The notes are not a git repository.' }
        }
        return {
          is_repo: true,
          branch: status.branch,
          upstream: status.upstream,
          ahead: status.ahead,
          behind: status.behind,
          last_commit: status.lastCommit,
          changes: status.changes,
          diff: diff ? await gitDiff(paths ?? []) : undefined,
        }
      }),
  )

  server.registerTool(
    'commit_notes',
    {
      description:
        'Commit changed notes with Nexus\'s own git commit (the same as the app\'s commit button). It does not ' +
        'push. Commit only when the learner asked for it or agreed: first show them git_status with diff for ' +
        'these paths. Name the files explicitly; only files that have changes are accepted. Write the message ' +
        'in the learner\'s language, saying which notes changed, and add no AI attribution to it.',
      inputSchema: {
        message: z.string().min(1),
        paths: z.array(z.string()).min(1).describe('Workspace-relative paths, as git_status lists them'),
      },
    },
    ({ message, paths }) =>
      tool(async () => {
        const status = await gitStatus()
        if (!status.isRepo) throw new Error('The notes are not a git repository; set one up in Nexus first.')
        const changed = status.changes.map((c) => c.path)
        // A changed folder is listed as `dir/`; a path inside it is fine.
        const unknown = paths.filter((p) => !changed.some((c) => c === p || (c.endsWith('/') && p.startsWith(c)) || c.startsWith(`${p.replace(/\/$/, '')}/`)))
        if (unknown.length > 0) throw new Error(`No changes in: ${unknown.join(', ')}. Changed: ${changed.join(', ') || 'nothing'}`)
        const result = await gitCommit(message, paths)
        if (!result.ok) throw new Error(result.message)
        const after = await gitStatus()
        return { committed: true, output: result.message, last_commit: after.lastCommit, ahead: after.ahead, still_changed: after.changes }
      }),
  )

  // -- learning ------------------------------------------------------------------

  server.registerTool(
    'get_learning_context',
    {
      description:
        'Call at the start of a learning conversation. Returns the topic, related notes, the state of each ' +
        'Bloom level (unknown / weak / solid), open misconceptions, classic questions and suggested openers ' +
        'in priority order.',
      inputSchema: { topic: z.string().describe('Topic name, alias or id, e.g. "attention"') },
      annotations: { readOnlyHint: true },
    },
    ({ topic }) => tool((s) => s.learningContext(topic)),
  )

  server.registerTool(
    'start_session',
    {
      description:
        'Start a learning conversation on a topic. An unknown topic is added as a candidate for the learner ' +
        'to confirm. Returns session_id.',
      inputSchema: { topic: z.string(), mode: z.enum(MODES) },
    },
    ({ topic, mode }) => tool((s) => s.startSession(topic, mode)),
  )

  server.registerTool(
    'record_probe',
    {
      description:
        'Record one probe: a question you asked and how the learner did. Call once per question. Record the ' +
        'hint level honestly. A right answer at a high Bloom level says nothing about lower levels; record ' +
        'those separately if you test them. Returns the recomputed state of that cell.',
      inputSchema: {
        session_id: z.string(),
        topic: z.string().optional().describe('Defaults to the session\'s topic'),
        bloom_level: z.enum(BLOOM_LEVELS),
        question: z.string(),
        outcome: z.enum(OUTCOMES),
        hint_level: z.number().int().min(0).max(3).optional().describe('0 none, 1 light, 2 broken down, 3 told'),
        misconception: z.string().optional().describe('A wrong belief this answer exposed'),
        resolves_misconception: z
          .string()
          .optional()
          .describe('Id of an open misconception this question re-tested; it clears only if answered alone'),
        uncertain: z.boolean().optional().describe('The learner said they were not sure'),
        classic_question_id: z.string().optional(),
        mode: z.enum(MODES).optional().describe('How this one was asked, e.g. feynman when the learner explained'),
      },
    },
    (input) =>
      tool((s) =>
        s.recordProbe({
          sessionId: input.session_id,
          topic: input.topic,
          bloom: input.bloom_level,
          question: input.question,
          outcome: input.outcome,
          hintLevel: input.hint_level,
          misconception: input.misconception,
          resolvesMisconception: input.resolves_misconception,
          uncertain: input.uncertain,
          classicQuestionId: input.classic_question_id,
          mode: input.mode,
        }),
      ),
  )

  server.registerTool(
    'end_session',
    {
      description:
        'End the conversation: store the summary and the openers for next time, write the session back as ' +
        'a note, and return how the state changed.',
      inputSchema: {
        session_id: z.string(),
        summary: z.string().describe('Markdown: what is solid, weak and still unknown'),
        next_openers: z.array(z.string()),
      },
    },
    ({ session_id, summary, next_openers }) =>
      tool((s) => s.endSession({ sessionId: session_id, summary, nextOpeners: next_openers })),
  )

  return server
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      try {
        resolve(text ? JSON.parse(text) : undefined)
      } catch {
        reject(new Error('invalid JSON'))
      }
    })
    req.on('error', reject)
  })
}

let httpServer: Server | null = null

export async function startMcpServer(onChanged: (paths: string[]) => void): Promise<void> {
  if (process.env.NL_MCP === '0' || httpServer) return
  const port = Number(process.env.NL_MCP_PORT) || DEFAULT_PORT
  const config = await loadConfig(port)
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`])
  const service = () => studyService(onChanged)

  httpServer = createServer((req, res) => {
    const deny = (status: number, message: string) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }))
    }
    if (!req.url?.startsWith('/mcp')) return deny(404, 'not found')
    if (req.headers.origin) return deny(403, 'browser requests are not accepted')
    if (!allowedHosts.has(req.headers.host ?? '')) return deny(403, 'bad host')
    if (req.headers.authorization !== `Bearer ${config.token}`) return deny(401, 'missing or wrong token')
    if (req.method !== 'POST') return deny(405, 'method not allowed')

    void (async () => {
      try {
        const body = await readBody(req)
        const server = buildServer(service)
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
        res.on('close', () => {
          void transport.close()
          void server.close()
        })
        await server.connect(transport)
        await transport.handleRequest(req, res, body)
      } catch (error) {
        if (!res.headersSent) deny(400, error instanceof Error ? error.message : 'bad request')
      }
    })()
  })

  httpServer.on('error', (error) => {
    console.error('[mcp] could not start:', error)
    httpServer = null
  })
  httpServer.listen(port, '127.0.0.1', () => {
    console.log(`[mcp] listening on ${config.url} (token in ${configPath()})`)
  })
}

export function stopMcpServer(): void {
  httpServer?.close()
  httpServer = null
}
