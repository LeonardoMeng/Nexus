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
    list: async () => Object.keys(files),
    read: async (file) => files[file] ?? null,
    write: async (file, contents) => {
      files[file] = contents
    },
  }
}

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
const store = new JsonPointStore(port)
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
chk('日志写成了 JSONL', port.files['reviews.jsonl'].trim().split('\n').length === 2)

// settings round-trip
await store.writeSettings({ provider: 'openai', model: 'gpt-x', dailyLimit: 5, questionLanguage: 'zh' })
const saved = await store.readSettings()
chk('设置可读写', saved.provider === 'openai' && saved.dailyLimit === 5)

// remove
await store.remove('p1')
chk('删除生效', (await store.all()).length === 0)

// corrupted file must not throw
const broken = memoryPort({ 'points.json': '{not json' })
const brokenStore = new JsonPointStore(broken)
await brokenStore.init()
chk('坏文件降级为空库', (await brokenStore.all()).length === 0)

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
