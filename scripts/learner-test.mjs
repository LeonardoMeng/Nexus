/**
 * The learner model and Learn on top of it: knowledge points, topics and
 * mastery in the harness (`.nexus/learner/`), Learn's questions, schedule and
 * review log in its own directory, joined for Learn's screens. Multi-person,
 * inheriting, privacy, weak points, and the move from Learn's old files.
 *
 *   npm run test:learn
 */
import { KnowledgeStore, mergeByName } from '../apps/desktop/src/renderer/src/learner/store.ts'
import { MemoryStore, pointTemplate } from '../apps/desktop/src/renderer/src/learner/memory.ts'
import { Learner } from '../apps/desktop/src/renderer/src/learner/api.ts'
import { updateMastery } from '../apps/desktop/src/renderer/src/learner/mastery.ts'
import { nameKey } from '../apps/desktop/src/renderer/src/learner/types.ts'
import { JsonPointStore } from '../apps/desktop/src/renderer/src/plugins/learn/jsonStore.ts'

const checks = []
const chk = (name, ok, detail = '') => checks.push([name, ok, detail])

function memoryPort(seed = {}) {
  const files = { ...seed }
  const ignored = new Set()
  return {
    files,
    ignored,
    list: async (dir) => {
      if (!dir) return Object.keys(files).filter((name) => !name.includes('/'))
      const prefix = `${dir}/`
      return [...new Set(Object.keys(files).filter((n) => n.startsWith(prefix)).map((n) => n.slice(prefix.length).split('/')[0]))]
    },
    read: async (file) => files[file] ?? null,
    write: async (file, contents) => void (files[file] = contents),
    remove: async (file) => void delete files[file],
    privacy: {
      ignored: async (dir) => ignored.has(dir),
      setIgnored: async (dir, value) => void (value ? ignored.add(dir) : ignored.delete(dir)),
    },
  }
}

const alice = { id: 'alice-1', name: 'Alice' }
const bob = { id: 'bob-2', name: 'Bob' }

/** One person's view: the harness's learner and Learn's store over shared ports. */
function person(user, learnerPort, learnPort) {
  const knowledge = new KnowledgeStore(learnerPort, { user, privacy: learnerPort.privacy, legacy: learnPort })
  const memory = new MemoryStore(learnerPort, async () => user)
  const learner = new Learner(knowledge, memory, async (name) => ({ ...user, name }))
  const api = learner.api('learn')
  const store = new JsonPointStore(learnPort, api, { privacy: learnPort.privacy })
  return { knowledge, memory, learner, api, store }
}

const point = (id, name, extra = {}) => ({
  id, name, aliases: [], statement: `${name} 的断言`, topics: ['ai'], createdAt: '2026-12-01T00:00:00.000Z',
  mastery: 0, reviews: 0, lastReviewedAt: null, dueAt: null, ...extra,
})

const hub = memoryPort()
const learnArea = memoryPort()
const a = person(alice, hub, learnArea)
await a.store.init()

chk('空库', (await a.store.all()).length === 0)
chk('默认设置', (await a.store.readSettings()).provider === 'deepseek')

// points go to the harness, schedule stays in Learn, mastery is not written by Learn
await a.store.upsert([point('p1', 'Self-Attention', { mastery: 0.9, dueAt: '2026-12-10T00:00:00.000Z' })])
const sharedPoints = JSON.parse(hub.files['points.json']).points
chk('知识点在 harness', sharedPoints.length === 1 && sharedPoints[0].name === 'Self-Attention')
chk('harness 的知识点不含进度字段', !('mastery' in sharedPoints[0]) && !('dueAt' in sharedPoints[0]))
chk('learn 目录没有知识点', learnArea.files['points.json'] === undefined)
chk('learn 保存排期', JSON.parse(learnArea.files['users/alice-1/state.json']).points.p1.dueAt === '2026-12-10T00:00:00.000Z')
chk('learn 不写掌握度', (await a.store.get('p1')).mastery === 0 && hub.files['users/alice-1/state.json'] === undefined)
chk('profile 在 harness', JSON.parse(hub.files['users/alice-1/profile.json']).name === 'Alice')

// a review logged in Learn is evidence for the harness
await a.store.log({ pointId: 'p1', at: '2026-12-02T00:00:00.000Z', score: 4, masteryAfter: 0.24, questionId: 'q1' })
await a.store.log({ pointId: 'p1', at: '2026-12-03T00:00:00.000Z', score: 1, masteryAfter: 0.23 })
const expected = updateMastery(updateMastery(0, 4), 1)
const mastery = (await a.api.state(['p1'])).p1
chk('复习结果变成掌握度', Math.abs(mastery.mastery - expected) < 1e-9 && mastery.evidence === 2, JSON.stringify(mastery))
chk('learn 看到 harness 的掌握度', Math.abs((await a.store.get('p1')).mastery - expected) < 1e-9)
const evidence = hub.files['users/alice-1/evidence.jsonl'].trim().split('\n').map((line) => JSON.parse(line))
chk('证据记来源和题目', evidence.length === 2 && evidence[0].source === 'learn' && evidence[0].ref === 'q1')
chk('复习日志留在 learn', learnArea.files['users/alice-1/reviews.jsonl'].trim().split('\n').length === 2)
chk('history 倒序', (await a.store.history('p1'))[0].score === 1)
chk('未知知识点的证据被忽略', Object.keys(await a.api.report([{ pointId: 'nope', score: 5, at: 'x' }])).length === 0)

// weak points: low mastery + a recent miss; a noted misconception
await a.store.upsert([point('p2', 'Softmax')])
await a.api.report([{ pointId: 'p2', score: 5, at: '2026-12-03T00:00:00.000Z' }, { pointId: 'p2', score: 5, at: '2026-12-04T00:00:00.000Z' }, { pointId: 'p2', score: 5, at: '2026-12-05T00:00:00.000Z' }])
let weak = await a.api.weakPoints()
chk('薄弱点：掌握度低且最近答错', weak.length === 1 && weak[0].pointId === 'p1' && weak[0].reasons.join() === 'low-mastery,recent-mistakes', JSON.stringify(weak))
const page = pointTemplate('p2', 'Softmax', '2026-12-05', true).replace('## Misconceptions\n', '## Misconceptions\n- Thinks outputs sum to more than 1 (unconfirmed)\n')
await a.memory.save('point', page, { by: 'you', pointId: 'p2' })
weak = await a.api.weakPoints()
chk('记忆里的误解也算薄弱点', weak.some((w) => w.pointId === 'p2' && w.reasons.includes('misconception')), JSON.stringify(weak))
await a.api.memory.note('Mixed up keys and values.', 'p1')
chk('插件记的笔记标明来源', (await a.memory.inbox())[0].by === 'plugin:learn')
chk('recall 取记忆页', (await a.api.memory.recall(['p1', 'p2'])).map((p) => p.pointId).join() === 'p2')

// onChange fires on writes
let changes = 0
const stop = a.api.onChange(() => (changes += 1))
await a.api.report([{ pointId: 'p2', score: 4, at: '2026-12-06T00:00:00.000Z' }])
stop()
await a.api.report([{ pointId: 'p2', score: 4, at: '2026-12-06T01:00:00.000Z' }])
chk('写入时通知', changes === 1)

// a second person: same points, own progress
const b = person(bob, hub, learnArea)
await b.store.init()
chk('另一个人共享知识点', (await b.store.get('p1')).name === 'Self-Attention')
chk('另一个人从零开始', (await b.store.get('p1')).mastery === 0 && (await b.store.get('p1')).dueAt === null)
const others = await b.store.otherLearners()
chk('看到其他学习者', others.length === 1 && others[0].name === 'Alice' && others[0].reviews > 0)

// inherit: harness copies mastery, Learn copies schedule and log
await b.api.identity.inherit('alice-1')
const b2 = person(bob, hub, learnArea)
await b2.store.init()
chk('继承掌握度', Math.abs((await b2.store.get('p1')).mastery - expected) < 1e-9)
chk('继承排期和日志', (await b2.store.get('p1')).dueAt === '2026-12-10T00:00:00.000Z' && (await b2.store.allLogs()).length === 2)
chk('继承不复制记忆', (await b2.memory.point('p2')) === null)
chk('记下继承来源', (await b2.api.identity.inheritedFrom()) === 'alice-1')
await b2.store.log({ pointId: 'p1', at: '2026-12-07T00:00:00.000Z', score: 5, masteryAfter: 0 })
chk('继承后各写各的', (await a.api.state(['p1'])).p1.evidence === 2)

// privacy set once, both directories follow
await a.store.setPrivate(true)
chk('harness 目录不提交', hub.ignored.has('users/alice-1'))
chk('learn 目录跟随', learnArea.ignored.has('users/alice-1'))

// remove
await a.store.remove('p2')
chk('删除知识点', (await a.api.points.list()).length === 1 && !(('p2') in (await a.api.state())))

// questions stay in Learn, attempts per person
await a.store.upsertQuestions([{ id: 'q1', pointIds: ['p1'], type: 'explain', prompt: 'Explain', reference: 'ref', origin: 'manual', createdAt: 'x', attempts: 3, lastScore: 2, wrongCount: 1, bookmarked: true }])
chk('题库在 learn', JSON.parse(learnArea.files['questions.json']).questions[0].id === 'q1' && hub.files['questions.json'] === undefined)
chk('作答记录按人', (await b2.store.allQuestions())[0].attempts === 0)

// corrupted files do not throw
const broken = person(alice, memoryPort({ 'points.json': '{not json' }), memoryPort())
chk('坏文件降级为空库', (await broken.store.all()).length === 0)

// ---- moving from Learn's own files (≤ v0.9) ----
const oldLearn = memoryPort({
  'points.json': JSON.stringify({ version: 2, points: [point('p9', 'Softmax'), point('p8', 'ReLU')].map(({ mastery, reviews, lastReviewedAt, dueAt, ...rest }) => rest) }),
  'topics.json': JSON.stringify({ version: 2, topics: [{ key: 'k', id: 'ai', path: ['AI'], level: 1, pageRel: 'ai.md', importedAt: 'x' }] }),
  'users/alice-1/profile.json': JSON.stringify(alice),
  'users/alice-1/state.json': JSON.stringify({ version: 1, points: { p9: { mastery: 0.6, reviews: 3, lastReviewedAt: '2026-12-01T00:00:00.000Z', dueAt: '2026-12-10T00:00:00.000Z' } }, questions: {} }),
  'users/alice-1/reviews.jsonl': JSON.stringify({ pointId: 'p9', at: '2026-12-01T00:00:00.000Z', score: 4, masteryAfter: 0.6, questionId: 'q9' }) + '\n',
  'users/bob-2/profile.json': JSON.stringify(bob),
  'users/bob-2/state.json': JSON.stringify({ version: 1, points: { p8: { mastery: 0.2, reviews: 1 } }, questions: {} }),
  'users/alice-1/memory/MEMORY.md': '- exam in March\n',
  'users/alice-1/memory/points/p9.md': pointTemplate('p9', 'Softmax', '2026-12-01', true),
})
const newHub = memoryPort()
const m = person(alice, newHub, oldLearn)
await m.store.init()
const p9 = await m.store.get('p9')
chk('迁移：知识点到 harness', (await m.api.points.list()).length === 2 && JSON.parse(newHub.files['topics.json']).topics[0].pageRel === 'ai.md')
chk('迁移：掌握度到 harness', p9.mastery === 0.6 && (await m.api.state(['p9'])).p9.evidence === 3)
chk('迁移：排期留在 learn', p9.dueAt === '2026-12-10T00:00:00.000Z' && p9.reviews === 3)
chk('迁移：复习日志变成证据', JSON.parse(newHub.files['users/alice-1/evidence.jsonl'].trim()).ref === 'q9')
chk('迁移：其他人的掌握度', JSON.parse(newHub.files['users/bob-2/state.json']).points.p8.mastery === 0.2 && JSON.parse(newHub.files['users/bob-2/profile.json']).name === 'Bob')
chk('迁移：记忆搬到 harness', newHub.files['users/alice-1/memory/MEMORY.md'] === '- exam in March\n' && newHub.files['users/alice-1/memory/points/p9.md'] !== undefined)
chk('迁移：learn 的旧文件不删', oldLearn.files['points.json'] !== undefined)
await m.api.report([{ pointId: 'p9', score: 0, at: '2026-12-08T00:00:00.000Z' }])
const m2 = person(alice, newHub, oldLearn)
await m2.store.init()
chk('迁移只发生一次', (await m2.api.state(['p9'])).p9.evidence === 4)

// Learn v1: progress inside the shared points.json
const v1 = memoryPort({
  'points.json': JSON.stringify({ version: 1, points: [point('p7', 'GELU', { mastery: 0.5, reviews: 2, dueAt: '2026-12-11T00:00:00.000Z' })] }),
  'reviews.jsonl': JSON.stringify({ pointId: 'p7', at: '2026-12-01T00:00:00.000Z', score: 3, masteryAfter: 0.5 }) + '\n',
  'settings.json': JSON.stringify({ dailyLimit: 7 }),
})
const v = person(alice, memoryPort(), v1)
await v.store.init()
const p7 = await v.store.get('p7')
chk('v1：掌握度到 harness', p7.mastery === 0.5)
chk('v1：排期到个人目录', p7.dueAt === '2026-12-11T00:00:00.000Z')
chk('v1：日志和设置到个人目录', (await v.store.allLogs()).length === 1 && (await v.store.readSettings()).dailyLimit === 7)

// merge semantics
const existing = [point('p1', 'Self-Attention', { aliases: ['自注意力'], topics: ['ai'], mastery: 0.8 })]
const merged = mergeByName(existing, [point('n1', 'self attention', { topics: ['python'], statement: '新的断言' }), point('n2', 'Softmax')])
chk('同名合并', merged.created === 1 && merged.merged === 1 && merged.points[0].mastery === 0.8)
chk('合并累加 topic、刷新断言', merged.points[0].topics.includes('python') && merged.points[0].statement === '新的断言')
chk('名字归一化', nameKey(' Self-Attention ') === 'self attention')

for (const [name, ok, detail] of checks) console.log(`${ok ? '✓' : '✗'} ${name}${!ok && detail ? ' — ' + detail : ''}`)
console.log(checks.every(([, ok]) => ok) ? '\nall good' : '\nFAILED')
process.exit(checks.every(([, ok]) => ok) ? 0 : 1)
