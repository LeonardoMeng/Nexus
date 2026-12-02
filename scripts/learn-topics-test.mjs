import { buildTopics, compareSiblings, diffTopics, retargetPoints, slugifyPath, topicKey } from '../apps/desktop/src/renderer/src/plugins/learn/topics.ts'

const checks = []
const chk = (name, ok, detail = '') => checks.push([name, ok, detail])
const h = (level, text) => ({ level, text })

const topics = buildTopics([
  {
    relPath: 'AI/_index.md',
    title: 'Artificial Intelligence',
    headings: [h(1, 'Transformer'), h(2, 'Attention Mechanism'), h(3, 'QKV'), h(2, 'Training')],
  },
  { relPath: 'Python.md', title: 'Python', headings: [h(1, 'Decorators')] },
])

chk('每个标题一个 topic', topics.length === 5, String(topics.length))
chk('topic 有完整路径', topics[1].path.join(' / ') === 'Artificial Intelligence / Transformer / Attention Mechanism', topics[1].path.join(' / '))
chk('H3 挂在 H2 下面', topics[2].path.length === 4)
chk('同 id 只出现一次', new Set(topics.map((t) => t.id)).size === topics.length)
chk('slug 去掉空格和标点', topics[1].id === 'artificial-intelligence/transformer/attention-mechanism', topics[1].id)
chk('跨页面同名标题不冲突', buildTopics([
  { relPath: 'a.md', title: 'A', headings: [h(1, 'Intro')] },
  { relPath: 'b.md', title: 'B', headings: [h(1, 'Intro')] },
]).length === 2)
chk('slug 支持中文', slugifyPath(['人工智能', '注意力机制']) === '人工智能/注意力机制')
chk('空标题被跳过', buildTopics([{ relPath: 'x.md', title: 'X', headings: [h(1, '  ')] }]).length === 0)
chk('层级回退正确', buildTopics([{ relPath: 'x.md', title: 'X', headings: [h(1, 'A'), h(2, 'B'), h(1, 'C')] }])
  .map((t) => t.path.join('/')).join('|') === 'X/A|X/A/B|X/C')

// ---- diff against what was imported -------------------------------------
const source = (headings) => [{ relPath: 'AI/_index.md', title: 'AI', headings }]
const stored = (topic) => ({
  key: topic.key,
  id: topic.id,
  path: topic.path,
  level: topic.level,
  pageRel: topic.pageRel,
  importedAt: '2026-12-01T00:00:00.000Z',
})

const firstScan = buildTopics(source([h(1, 'Transformer'), h(2, 'Attention')]))
const empty = diffTopics(firstScan, [])
chk('首次扫描全部是新主题', empty.added.length === 2 && empty.changed.length === 0)

const imported = firstScan.map(stored)
const rescan = diffTopics(firstScan, imported)
chk('已入库的不再显示', rescan.added.length === 0 && rescan.unchanged === 2)

// a heading moves: same text, new path → reported as changed, not added
const movedScan = buildTopics(source([h(1, 'Attention'), h(2, 'Transformer')]))
const moved = diffTopics(movedScan, imported)
chk('层级变化被识别为 changed', moved.changed.length === 2 && moved.added.length === 0,
  `changed ${moved.changed.length}`)

chk('同页同标题的 key 稳定', topicKey('AI/_index.md', 'Attention') === topicKey('AI/_index.md', ' attention '))

// points follow the moved topic
const point = {
  id: 'p1', name: 'X', aliases: [], statement: 's', topics: [firstScan[1].id],
  createdAt: '', mastery: 0, reviews: 0, lastReviewedAt: null, dueAt: null,
}
const retargeted = retargetPoints([point], moved.changed)
// "Attention" became the H1, so its topic id is now ai/attention.
chk('移动后知识点跟着改指向', retargeted.points[0].topics[0] === 'ai/attention',
  `${point.topics[0]} → ${retargeted.points[0].topics[0]}`)
chk('记录了受影响的点数', retargeted.touched === 1)

// ---- sibling order -------------------------------------------------------
const sibling = (key, order) => ({ key, id: key, path: key.split('/'), level: 2, pageRel: '', importedAt: '', order })
const sorted = [sibling('a/Zebra', 1), sibling('a/Alpha', 2), sibling('a/Nope', undefined)].sort(compareSiblings)
chk('按 order 排序而不是字母', sorted.map((t) => t.path.at(-1)).join(',') === 'Zebra,Alpha,Nope',
  sorted.map((t) => t.path.at(-1)).join(','))
chk('没有 order 的排最后', sorted.at(-1).path.at(-1) === 'Nope')
chk('order 相同回退到 key', ['b', 'a'].map((k) => sibling(k, 1)).sort(compareSiblings)[0].key === 'a')

for (const [name, ok, detail] of checks) console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
console.log(checks.every(([, ok]) => ok) ? '\nall good' : '\nFAILED')
process.exit(checks.every(([, ok]) => ok) ? 0 : 1)
