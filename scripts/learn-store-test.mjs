/**
 * Data-layer checks for the Learn plugin: the JSON backend behind the
 * PointStore contract, driven through an in-memory DataPort.
 *
 *   npm run test:learn
 */
import { JsonPointStore, mergeByName } from '../apps/desktop/src/renderer/src/plugins/learn/jsonStore.ts'
import { nameKey } from '../apps/desktop/src/renderer/src/plugins/learn/types.ts'

const checks = []
const chk = (name, ok, detail = '') => checks.push([name, ok, detail])

function memoryPort(seed = {}) {
  const files = { ...seed }
  return {
    files,
    // Top level: file names; with `dir`: the next path segment under it.
    list: async (dir) => {
      if (!dir) return Object.keys(files).filter((name) => !name.includes('/'))
      const prefix = `${dir}/`
      return Array.from(
        new Set(
          Object.keys(files)
            .filter((name) => name.startsWith(prefix))
            .map((name) => name.slice(prefix.length).split('/')[0]),
        ),
      )
    },
    read: async (file) => files[file] ?? null,
    write: async (file, contents) => {
      files[file] = contents
    },
    remove: async (file) => {
      delete files[file]
    },
  }
}

const alice = { id: 'alice-1', name: 'Alice' }
const bob = { id: 'bob-2', name: 'Bob' }

const point = (id, name, extra = {}) => ({
  id,
  name,
  aliases: [],
  statement: `${name} 的断言`,
  topics: ['ai'],
  createdAt: '2026-12-01T00:00:00.000Z',
  mastery: 0,
  reviews: 0,
  lastReviewedAt: null,
  dueAt: null,
  ...extra,
})

const port = memoryPort()
const store = new JsonPointStore(port, { user: alice })
await store.init()

// empty state
chk('空库返回空数组', (await store.all()).length === 0)
chk('默认设置是 deepseek', (await store.readSettings()).provider === 'deepseek')

// insert
const inserted = await store.upsert([point('p1', 'Self-Attention')])
chk('插入一条', inserted.created === 1 && (await store.all()).length === 1)

// update by id keeps identity
const updated = await store.upsert([point('p1', 'Self-Attention', { mastery: 0.4 })])
chk('按 id 更新而不是新增', updated.updated === 1 && (await store.all()).length === 1)
chk('更新写入了新字段', (await store.get('p1')).mastery === 0.4)

// log + history
await store.log({ pointId: 'p1', at: '2026-12-02T00:00:00.000Z', score: 4, masteryAfter: 0.24 })
await store.log({ pointId: 'p1', at: '2026-12-03T00:00:00.000Z', score: 5, masteryAfter: 0.468 })
const history = await store.history('p1')
chk('历史按时间倒序', history[0].score === 5 && history[1].score === 4)
chk('日志写成了 JSONL', port.files['users/alice-1/reviews.jsonl'].trim().split('\n').length === 2)
chk('日志在个人目录，不在共享目录', port.files['reviews.jsonl'] === undefined)
chk('共享的 points.json 不含掌握度', !JSON.parse(port.files['points.json']).points[0].hasOwnProperty('mastery'))
chk('掌握度写进个人 state.json', JSON.parse(port.files['users/alice-1/state.json']).points.p1.mastery === 0.4)
chk('写入了 profile.json', JSON.parse(port.files['users/alice-1/profile.json']).name === 'Alice')

// a second person sees the same points, with their own (empty) progress
const bobStore = new JsonPointStore(port, { user: bob })
await bobStore.init()
const bobView = await bobStore.get('p1')
chk('另一个人共享知识点', bobView !== null && bobView.name === 'Self-Attention')
chk('另一个人的掌握度从零开始', bobView.mastery === 0 && bobView.reviews === 0)
chk('另一个人没有自己的进度', (await bobStore.hasOwnProgress()) === false)
const seen = await bobStore.otherLearners()
chk('能看到其他学习者', seen.length === 1 && seen[0].name === 'Alice' && seen[0].reviews === 2)

// inherit = copy, the original stays
await bobStore.inherit('alice-1')
chk('继承后掌握度一致', (await bobStore.get('p1')).mastery === 0.4)
chk('继承后有自己的进度', (await bobStore.hasOwnProgress()) === true)
chk('继承后日志一致', (await bobStore.allLogs()).length === 2)
chk('继承不动原目录', port.files['users/alice-1/state.json'] !== undefined)
await bobStore.upsert([{ ...(await bobStore.get('p1')), mastery: 0.9 }])
chk('继承后各写各的', (await store.get('p1')).mastery === 0.4)

// settings round-trip
await store.writeSettings({ provider: 'openai', model: 'gpt-x', dailyLimit: 5, questionLanguage: 'zh' })
const saved = await store.readSettings()
chk('设置可读写', saved.provider === 'openai' && saved.dailyLimit === 5)

// remove
await store.remove('p1')
chk('删除生效', (await store.all()).length === 0)

// corrupted file must not throw
const broken = memoryPort({ 'points.json': '{not json' })
const brokenStore = new JsonPointStore(broken, { user: alice })
await brokenStore.init()
chk('坏文件降级为空库', (await brokenStore.all()).length === 0)

// questions: shared prompt, personal attempts
await store.upsertQuestions([
  { id: 'q1', pointIds: ['p2'], type: 'explain', prompt: 'Explain', reference: 'ref', origin: 'manual', createdAt: '2026-12-01T00:00:00.000Z', attempts: 3, lastScore: 2, wrongCount: 1, bookmarked: true },
])
chk('题目共享文件不含作答记录', !JSON.parse(port.files['questions.json']).questions[0].hasOwnProperty('attempts'))
chk('题目作答记录在个人目录', JSON.parse(port.files['users/alice-1/state.json']).questions.q1.wrongCount === 1)
const bobQuestion = (await bobStore.allQuestions()).find((question) => question.id === 'q1')
chk('另一个人的题目作答从零开始', bobQuestion.attempts === 0 && bobQuestion.bookmarked === false)

// legacy (v1) files: progress in the shared files moves to whoever opens first
const legacy = memoryPort({
  'points.json': JSON.stringify({ version: 1, points: [point('p9', 'Softmax', { mastery: 0.6, reviews: 3, dueAt: '2026-12-10T00:00:00.000Z' })] }),
  'questions.json': JSON.stringify({ version: 1, questions: [{ id: 'q9', pointId: 'p9', type: 'explain', prompt: 'Explain', reference: 'r', origin: 'auto', createdAt: 'x', attempts: 2, lastScore: 4, wrongCount: 1, bookmarked: true }] }),
  'reviews.jsonl': JSON.stringify({ pointId: 'p9', at: '2026-12-01T00:00:00.000Z', score: 4, masteryAfter: 0.6 }) + '\n',
  'settings.json': JSON.stringify({ dailyLimit: 7 }),
})
const migrated = new JsonPointStore(legacy, { user: alice })
await migrated.init()
const p9 = await migrated.get('p9')
chk('迁移保留掌握度', p9.mastery === 0.6 && p9.reviews === 3 && p9.dueAt === '2026-12-10T00:00:00.000Z')
chk('迁移后共享文件去掉了进度', !JSON.parse(legacy.files['points.json']).points[0].hasOwnProperty('mastery'))
chk('迁移题目作答记录', (await migrated.allQuestions())[0].wrongCount === 1 && (await migrated.allQuestions())[0].pointIds[0] === 'p9')
chk('迁移复习日志', (await migrated.allLogs()).length === 1 && legacy.files['reviews.jsonl'] === undefined)
chk('迁移设置', (await migrated.readSettings()).dailyLimit === 7 && legacy.files['settings.json'] === undefined)
const again = new JsonPointStore(legacy, { user: bob })
await again.init()
chk('迁移只发生一次', (await again.get('p9')).mastery === 0 && (await migrated.allLogs()).length === 1)

// merge semantics
const existing = [point('p1', 'Self-Attention', { aliases: ['自注意力'], topics: ['ai'], mastery: 0.8 })]
const merged = mergeByName(existing, [
  point('new-1', 'self attention', { topics: ['python'], statement: '新的断言' }),
  point('new-2', 'Softmax'),
])
chk('同名合并而不是新增', merged.created === 1 && merged.merged === 1)
chk('合并保留掌握度', merged.points[0].mastery === 0.8)
chk('合并累加 topic', merged.points[0].topics.includes('python') && merged.points[0].topics.includes('ai'))
chk('合并刷新断言', merged.points[0].statement === '新的断言')
chk('名字归一化', nameKey(' Self-Attention ') === 'self attention')

for (const [name, ok, detail] of checks) console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
console.log(checks.every(([, ok]) => ok) ? '\nall good' : '\nFAILED')
process.exit(checks.every(([, ok]) => ok) ? 0 : 1)
