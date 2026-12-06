/**
 * Daily memory sorting ("dreaming"): when it runs, what it reads, what it
 * writes, and that a bad reply writes nothing. Driven by a scripted model.
 *
 *   npm run test:memory
 */
import { MemoryStore } from '../apps/desktop/src/renderer/src/learner/memory.ts'
import { dream, isDue, parseFiles } from '../apps/desktop/src/renderer/src/learner/dream.ts'

const checks = []
const chk = (name, ok, detail = '') => checks.push([name, ok, detail])

function memoryPort() {
  const files = new Map()
  return {
    files,
    list: async (dir = '') => {
      const prefix = dir ? `${dir}/` : ''
      const names = new Set()
      for (const key of files.keys()) if (key.startsWith(prefix)) names.add(key.slice(prefix.length).split('/')[0])
      return [...names]
    },
    read: async (file) => (files.has(file) ? files.get(file) : null),
    write: async (file, contents) => void files.set(file, contents),
    remove: async (file) => void files.delete(file),
  }
}

const H = 60 * 60 * 1000
let clock = Date.parse('2026-12-06T10:00:00Z')
const now = () => new Date(clock)

const chats = [
  {
    id: 'c1', title: 'Bayes', agentId: 'learn.tutor', pageRel: 'prob.md', workspace: '/w',
    createdAt: '2026-12-05T09:00:00Z', updatedAt: '2026-12-05T10:00:00Z', history: [],
    entries: [
      { type: 'user', text: 'I keep mixing up P(A|B) and P(B|A).' },
      { type: 'tool', call: { id: 't', name: 'x', input: {} }, ok: true, result: 'SECRET TOOL OUTPUT' },
      { type: 'assistant', text: 'Try the 1000 people picture.' },
      { type: 'user', text: 'Oh, the picture made it click.' },
    ],
  },
  {
    id: 'c2', title: 'Other agent', agentId: 'other.agent', pageRel: null, workspace: '/w',
    createdAt: '2026-12-05T09:00:00Z', updatedAt: '2026-12-05T11:00:00Z', history: [],
    entries: [{ type: 'user', text: 'NOT FOR LEARN' }],
  },
]
const chatSource = {
  list: async () => chats.map(({ id, title, agentId, pageRel, updatedAt }) => ({ id, title, agentId, pageRel, updatedAt })),
  read: async (id) => chats.find((chat) => chat.id === id) ?? null,
}

function scripted(replies) {
  const requests = []
  const chat = async (request) => {
    requests.push(JSON.parse(JSON.stringify(request)))
    const next = replies.shift()
    if (!next || next.error) return { ok: false, message: { role: 'assistant', content: '', toolCalls: [] }, error: next?.error ?? 'no reply' }
    return { ok: true, message: { role: 'assistant', content: next, toolCalls: [] } }
  }
  return { chat, requests }
}

const evidenceLog = []
const bank = [
  { id: 'p1', name: 'Bayes rule', aliases: [], topics: ['t1'], mastery: 0.4, reviews: 3 },
  { id: 'p2', name: 'Variance', aliases: [], topics: ['t2'], mastery: 0.9, reviews: 8 },
]
function setup(replies, port = memoryPort()) {
  const memory = new MemoryStore(port, async () => ({ id: 'u1' }), now)
  const model = scripted(replies)
  const deps = {
    memory,
    chats: chatSource,
    chat: model.chat,
    points: async () => bank,
    pointsInPlay: async (pageRel) => (pageRel === 'prob.md' ? ['p1'] : []),
    evidenceSince: async (since) => evidenceLog.filter((entry) => !since || entry.at > since),
    language: 'en',
    now,
  }
  return { memory, model, deps, port }
}

const pointPage = (body) =>
  `---\npoint: p1\nname: Bayes rule\nstatus: active\nupdated: 2026-12-01\n---\n## Sticking points\n${body}\n## Misconceptions\n\n## What worked\n- The 1000 people picture (chat "Bayes", 2026-12-05)\n`
const good = JSON.stringify({
  files: [
    { kind: 'overview', content: '- Studying probability; Bayes rule is the current sticking point.', reason: 'first overview' },
    { kind: 'point', pointId: 'p1', content: pointPage('- Mixes up P(A|B) and P(B|A), unconfirmed (chat "Bayes", 2026-12-05)'), reason: 'new page' },
  ],
})

// -- when it runs
chk('due with no runs', isDue({ processed: {}, runs: [] }, now()))
chk('not due within a day', !isDue({ processed: {}, runs: [], lastRunAt: new Date(clock - 2 * H).toISOString() }, now()))
chk('due after a day', isDue({ processed: {}, runs: [], lastRunAt: new Date(clock - 25 * H).toISOString() }, now()))
chk('paused is never due', !isDue({ processed: {}, runs: [], paused: true }, now()))
chk(
  'not due soon after a failure',
  !isDue({ processed: {}, runs: [{ at: new Date(clock - H).toISOString(), result: 'failed' }] }, now()),
)
chk('parse tolerates fences', parseFiles('Here:\n```json\n{"files":[{"kind":"overview","content":"x"}]}\n```')?.length === 1)
chk('parse rejects prose', parseFiles('no json here') === null)

// -- nothing new
{
  const empty = { list: async () => [], read: async () => null }
  const { memory, deps, model } = setup([])
  deps.chats = empty
  chk('auto with nothing new: no run', (await dream(deps)) === null && model.requests.length === 0)
  chk('auto with nothing new: no trace', (await memory.dreamState()).runs.length === 0)
  const forced = await dream(deps, { force: true })
  chk('forced with nothing new: skipped', forced?.result === 'skipped' && model.requests.length === 0)
}

// -- a good run
const { memory, model, deps, port } = setup([good])
await memory.remember('Prefers pictures over formulas.', { by: 'tutor', pointId: 'p1' })
await memory.save('profile', '- Likes short questions.', { by: 'you' })
const run = await dream(deps)
const prompt = model.requests[0]?.messages[0]?.content ?? ''
chk('run ok', run?.result === 'ok' && run.chats === 2 && run.notes === 1 && run.changes === 2, JSON.stringify(run))
chk('prompt has the tutor chat', prompt.includes('mixing up P(A|B)') && prompt.includes('"Bayes"'))
chk('prompt has every agent\'s chats', prompt.includes('NOT FOR LEARN'))
chk('prompt skips tool output', !prompt.includes('SECRET TOOL OUTPUT'))
chk('prompt has the note', prompt.includes('Prefers pictures'))
chk('prompt has point with mastery', prompt.includes('p1: Bayes rule (mastery 40%'))
chk('prompt lists files you edited', prompt.includes('profile.md'))
chk('system prompt states purpose and language', model.requests[0].system.includes('teach') && model.requests[0].system.includes('in English'))
chk('no tools offered', model.requests[0].tools.length === 0)
chk('overview written', port.files.get('users/u1/memory/MEMORY.md')?.includes('Bayes rule is the current'))
chk('point page written', (await memory.point('p1'))?.body.includes('Mixes up'))
const log = await memory.changelog()
chk('changes logged as dream with one batch', log.slice(0, 2).every((c) => c.by === 'dream' && c.batch === run.batch && c.reason))
chk('inbox cleared', (await memory.inbox()).length === 0)
const state = await memory.dreamState()
chk('chats marked processed', state.processed.c1 === chats[0].updatedAt && state.processed.c2 === chats[1].updatedAt)
chk('run recorded', state.lastRunAt === now().toISOString() && state.runs.at(-1).result === 'ok')

// -- not again the same day; a changed chat comes back next day
clock += 2 * H
chk('second run same day: not due', (await dream(deps)) === null)
clock += 23 * H
chk('next day, nothing new: no run', (await dream(deps)) === null && model.requests.length === 1)
chats[0].updatedAt = new Date(clock).toISOString()
chats[0].entries.push({ type: 'user', text: 'Now I get it.' })
const again = setup([JSON.stringify({ files: [] })], port)
const second = await dream(again.deps)
chk('changed chat sorted again', second?.result === 'ok' && second.chats === 1 && second.changes === 0)

// -- undo a whole run
for (const change of (await memory.changelog()).filter((c) => c.batch === run.batch)) await memory.undo(change)
chk('undo run removes its files', port.files.get('users/u1/memory/MEMORY.md') === undefined && (await memory.point('p1')) === null)

// -- a bad reply, fixed on retry
{
  const bad = JSON.stringify({ files: [{ kind: 'point', pointId: 'p9', content: 'x' }] })
  const { deps: d, model: m, memory: mem } = setup([bad, good])
  const fixed = await dream(d)
  chk('retry after problems', fixed?.result === 'ok' && m.requests.length === 2)
  chk('retry message names the problem', m.requests[1].messages.at(-1).content.includes('point p9'))
  chk('retry keeps its own reply in history', m.requests[1].messages[1].role === 'assistant')
  chk('fixed run writes', (await mem.point('p1')) !== null)
}

// -- bad twice: nothing written
{
  const long = JSON.stringify({ files: [{ kind: 'overview', content: Array.from({ length: 80 }, (_, i) => `- ${i}`).join('\n') }] })
  const { deps: d, memory: mem, port: p } = setup([long, long])
  await mem.remember('Keep me.', { by: 'tutor' })
  const failed = await dream(d)
  chk('failed after two bad replies', failed?.result === 'failed' && failed.reason.includes('too long'), failed?.reason)
  chk('failed run writes nothing', p.files.get('users/u1/memory/MEMORY.md') === undefined)
  chk('failed run keeps inbox', (await mem.inbox()).length === 1)
  chk('failed run is not a success', !(await mem.dreamState()).lastRunAt)
  chk('no retry right after failing', (await dream(d)) === null)
}

// -- model unavailable
{
  const { deps: d } = setup([{ error: 'no key' }])
  const failed = await dream(d)
  chk('model error recorded', failed?.result === 'failed' && failed.reason === 'no key')
}

// -- review misses alone start a run and reach the prompt
{
  const { deps: d, model: m } = setup([JSON.stringify({ files: [] })])
  d.chats = { list: async () => [], read: async () => null }
  evidenceLog.push({ pointId: 'p1', score: 1, at: '2026-12-08T00:00:00Z', source: 'learn', detail: 'swapped A and B' })
  evidenceLog.push({ pointId: 'p2', score: 5, at: '2026-12-08T00:00:00Z', source: 'learn' })
  const r = await dream(d)
  const sent = m.requests[0]?.messages[0]?.content ?? ''
  chk('misses alone start a run', r?.result === 'ok')
  chk('misses reach the prompt', sent.includes('p1: 1 (learn) swapped A and B') && !sent.includes('p2: 5'))
  chk('missed point is in play', sent.includes('## p1: Bayes rule'))
  evidenceLog.length = 0
}

// -- paused
{
  const { deps: d, memory: mem, model: m } = setup([good])
  await mem.saveDreamState({ processed: {}, runs: [], paused: true })
  chk('paused: no automatic run', (await dream(d)) === null && m.requests.length === 0)
  chk('paused: forced run still works', (await dream(d, { force: true }))?.result === 'ok')
}

const failed = checks.filter(([, ok]) => !ok)
for (const [name, ok, detail] of checks) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ` — ${detail}` : ''}`)
console.log(`\n${checks.length - failed.length}/${checks.length} passed`)
if (failed.length) process.exit(1)
