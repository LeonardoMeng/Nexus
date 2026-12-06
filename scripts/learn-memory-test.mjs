/**
 * The tutor's memory: file format, limits, change log and undo, inbox,
 * search, the prompt section, and the chat search tool.
 *
 *   npm run test:memory
 */
import {
  MemoryStore,
  parsePointPage,
  pointTemplate,
  validateMemory,
} from '../apps/desktop/src/renderer/src/plugins/learn/memory.ts'
import { memoryTools } from '../apps/desktop/src/renderer/src/plugins/learn/memoryTools.ts'
import { chatTools } from '../apps/desktop/src/renderer/src/agent/chatTools.ts'
import { pointsInPlay } from '../apps/desktop/src/renderer/src/plugins/learn/harness.ts'
import { buildSystem } from '../apps/desktop/src/renderer/src/agent/context.ts'

const checks = []
const chk = (name, ok, detail = '') => checks.push([name, ok, detail])

/** In-memory plugin storage with directories, like the IPC one. */
function memoryPort() {
  const files = new Map()
  return {
    files,
    list: async (dir = '') => {
      const prefix = dir ? `${dir}/` : ''
      const names = new Set()
      for (const key of files.keys()) {
        if (key.startsWith(prefix)) names.add(key.slice(prefix.length).split('/')[0])
      }
      return [...names]
    },
    read: async (file) => (files.has(file) ? files.get(file) : null),
    write: async (file, contents) => void files.set(file, contents),
    remove: async (file) => void files.delete(file),
  }
}

let clock = Date.parse('2026-12-06T10:00:00Z')
const now = () => new Date((clock += 1000))
const port = memoryPort()
const memory = new MemoryStore(port, async () => ({ id: 'u1' }), now)
const base = 'users/u1/memory'

// -- format and limits
const page = pointTemplate('p1', 'Bayes rule', '2026-12-01', true)
const parsed = parsePointPage(page)
chk('template parses', parsed.pointId === 'p1' && parsed.name === 'Bayes rule' && parsed.status === 'active')
chk('template valid', validateMemory('point', page, 'p1').length === 0)
chk('missing front matter refused', validateMemory('point', '## x\n', 'p1').some((p) => p.includes('point')))
chk('wrong point refused', validateMemory('point', page, 'p2').length > 0)
chk('bad status refused', validateMemory('point', page.replace('status: active', 'status: done'), 'p1').length > 0)
const long = Array.from({ length: 61 }, (_, i) => `- line ${i}`).join('\n')
chk('overview line limit', validateMemory('overview', long).some((p) => p.includes('61 lines')))
chk('overview at limit ok', validateMemory('overview', long.split('\n').slice(0, 60).join('\n')).length === 0)

// -- save, log, undo
const c1 = await memory.save('overview', '- Learning probability for an exam in March.', { by: 'you' })
chk('overview written', port.files.get(`${base}/MEMORY.md`)?.startsWith('- Learning probability'))
chk('change logged', c1 && c1.before === null && c1.by === 'you' && c1.file === 'MEMORY.md')
chk('unchanged save not logged', (await memory.save('overview', '- Learning probability for an exam in March.\n', { by: 'you' })) === null)

const body = page.replace('## Sticking points\n', '## Sticking points\n- Mixes up P(A|B) and P(B|A) (2026-12-05, unconfirmed)\n')
await memory.save('point', body, { by: 'tutor', pointId: 'p1' })
const saved = await memory.point('p1')
chk('point saved with fresh date', saved?.updated === '2026-12-06', saved?.updated)
chk('point listed', (await memory.points()).map((p) => p.pointId).join() === 'p1')

let refused = ''
try {
  await memory.save('overview', long, { by: 'dream' })
} catch (error) {
  refused = error.message
}
chk('over-limit save refused', refused.includes('too long'), refused)
chk('refused save not written', port.files.get(`${base}/MEMORY.md`).startsWith('- Learning'))

let badId = ''
try {
  await memory.save('point', body, { by: 'you', pointId: '../x' })
} catch (error) {
  badId = error.message
}
chk('unsafe point id refused', badId.includes('invalid point id'))

const c2 = await memory.save('overview', '- Exam moved to April.', { by: 'you' })
await memory.undo(c2)
chk('undo restores', port.files.get(`${base}/MEMORY.md`).includes('March'))
const log = await memory.changelog()
chk('undo is logged newest first', log[0].reason === `undo ${c2.id}` && log.length === 4, JSON.stringify(log.map((e) => e.reason)))

const removed = await memory.removePoint('p1', 'you')
chk('remove logged', removed.after === null && (await memory.point('p1')) === null)
await memory.undo(removed)
chk('undo remove brings page back', (await memory.point('p1'))?.name === 'Bayes rule')

// -- inbox
const tools = Object.fromEntries(memoryTools(memory).map((tool) => [tool.name, tool]))
await tools.remember.run({ note: '  Prefers   worked examples before definitions. ', pointId: 'p1' })
const inbox = await memory.inbox()
chk('remember goes to inbox', inbox.length === 1 && inbox[0].text === 'Prefers worked examples before definitions.' && inbox[0].by === 'tutor')
chk('remember leaves pages alone', !port.files.get(`${base}/points/p1.md`).includes('worked examples'))
let empty = ''
try {
  await tools.remember.run({ note: '   ' })
} catch (error) {
  empty = error.message
}
chk('empty remember refused', empty === 'nothing to remember')
await memory.forget(inbox[0].id)
chk('forget clears inbox entry', (await memory.inbox()).length === 0)
await tools.remember.run({ note: 'Asked twice about conditional independence.' })

// -- search and recall
const hits = await tools.search_memory.run({ query: 'p(a|b)' })
chk('search finds point line', hits.length === 1 && hits[0].pointId === 'p1', JSON.stringify(hits))
chk('search finds inbox', (await memory.search('conditional')).some((h) => h.file === 'inbox.jsonl'))
chk('search by page name', (await memory.search('bayes mixes')).length === 1)
const recalled = await tools.recall.run({ pointIds: ['p1', 'nope', '../x'] })
chk('recall returns pages and misses', recalled[0].name === 'Bayes rule' && recalled[1].missing && recalled[2].missing)

// -- prompt section
await memory.save('profile', '- Likes short questions.', { by: 'you' })
const context = await memory.context(['p1'], 2000)
chk('context has overview, profile, point', context.includes('March') && context.includes('Likes short') && context.includes('P(A|B)'))
chk('context has caveat', context.includes('out of date'))
chk('context drops empty sections', !context.includes('## Misconceptions'), context)
chk('context within budget', (await memory.context(['p1'], 300)).length <= 300)
chk('context empty when nothing', (await new MemoryStore(memoryPort(), async () => ({ id: 'u2' })).context([], 1000)) === '')

await memory.save('point', (await memory.read('point', 'p1')).replace('status: active', 'status: archived'), { by: 'dream', pointId: 'p1' })
chk('archived page left out', !(await memory.context(['p1'], 2000)).includes('P(A|B)'))
await memory.save('point', (await memory.read('point', 'p1')).replace('status: archived', 'status: settled'), { by: 'dream', pointId: 'p1' })
const settled = await memory.context(['p1'], 2000)
chk('settled page gives one line', settled.includes('(settled') && settled.includes('P(A|B)'))

// -- system prompt
const budget = { maxToolCallsPerTurn: 3, maxContextChars: 1000, maxTurnsPerSession: 5 }
const system = buildSystem({ skill: 'SKILL', extra: 'X'.repeat(500), page: null, language: 'en', budget })
chk('extra goes after skill', system.startsWith('SKILL\n\nXXX'))
chk('extra capped to a tenth', !system.includes('X'.repeat(101)), String(system.length))

// -- search_chats
const chats = [
  { id: 'a', title: 'Bayes', updatedAt: '2026-12-01T00:00:00Z', entries: [{ type: 'user', text: 'Why is P(A|B) not P(B|A)?' }, { type: 'tool', call: {}, ok: true, result: 'P(A|B)' }] },
  { id: 'b', title: 'Other', updatedAt: '2026-12-05T00:00:00Z', entries: [{ type: 'assistant', text: 'Think about P(A|B) as a fraction.' }] },
]
const [searchChats] = chatTools({
  list: async () => chats.map(({ id, title, updatedAt }) => ({ id, title, updatedAt })),
  read: async (id) => chats.find((chat) => chat.id === id) ?? null,
})
const found = await searchChats.run({ query: 'p(a|b)' })
chk('chat search newest first, skips tool rows', found.length === 2 && found[0].chatId === 'b' && found[1].role === 'learner', JSON.stringify(found))
chk('chat search empty query', (await searchChats.run({ query: ' ' })).length === 0)

// -- which points' pages go into the prompt
const fakeStore = {
  all: async () => [
    { id: 'p1', name: 'Bayes rule', aliases: ['Bayes theorem'], topics: ['t1'] },
    { id: 'p2', name: 'Variance', aliases: [], topics: ['t2'] },
    { id: 'p3', name: 'Mean', aliases: [], topics: ['t1'] },
  ],
  allTopics: async () => [
    { id: 't1', pageRel: 'prob.md' },
    { id: 't2', pageRel: 'stats.md' },
  ],
}
const inPlay = await pointsInPlay(fakeStore, 'prob.md', 'how does variance relate?')
chk('points in play: named first, then the page', inPlay.join() === 'p2,p1,p3', inPlay.join())
chk('points in play: no page, nothing named', (await pointsInPlay(fakeStore, null, 'hello')).length === 0)

const failed = checks.filter(([, ok]) => !ok)
for (const [name, ok, detail] of checks) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ` — ${detail}` : ''}`)
console.log(`\n${checks.length - failed.length}/${checks.length} passed`)
if (failed.length) process.exit(1)
