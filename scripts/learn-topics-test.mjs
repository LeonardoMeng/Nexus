import { buildTopics, slugifyPath } from '../apps/desktop/src/renderer/src/plugins/learn/topics.ts'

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

for (const [name, ok, detail] of checks) console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
console.log(checks.every(([, ok]) => ok) ? '\nall good' : '\nFAILED')
process.exit(checks.every(([, ok]) => ok) ? 0 : 1)
