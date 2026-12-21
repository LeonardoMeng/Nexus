import { gradeAnswer, terms } from '../apps/desktop/src/renderer/src/plugins/learn/grade.ts'
import { pickQueue, applyAnswer } from '../apps/desktop/src/renderer/src/plugins/learn/session.ts'
import { pickQuestionQueue, inMistakeBook } from '../apps/desktop/src/renderer/src/plugins/learn/questions.ts'
import { parseQuestionImport } from '../apps/desktop/src/renderer/src/plugins/learn/questionImport.ts'

const checks = []
const chk = (name, ok, detail = '') => checks.push([name, ok, detail])
const now = Date.parse('2026-12-02T00:00:00Z')

const point = (id, extra = {}) => ({
  id,
  name: id,
  aliases: [],
  statement: 'computes attention weights using query key value vectors',
  topics: ['ai/attention'],
  createdAt: '',
  mastery: 0,
  reviews: 0,
  lastReviewedAt: null,
  dueAt: null,
  ...extra,
})

// ---- grading -------------------------------------------------------------
const full = gradeAnswer(
  'It computes attention weights using query, key and value vectors',
  'computes attention weights using query key value vectors',
)
chk('完整回答得满分', full.score === 5, String(full.score))

const partial = gradeAnswer('it computes weights', 'computes attention weights using query key value vectors')
chk('部分回答得分更低', partial.score > 0 && partial.score < 5, String(partial.score))
chk('缺失项被列出', partial.missing.length > 0, partial.missing.join(','))

const wrong = gradeAnswer('完全无关的答案', 'computes attention weights using query key value vectors')
chk('无关回答得 0 分', wrong.score === 0, String(wrong.score))
chk('空回答得 0 分', gradeAnswer('', 'computes attention weights').score === 0)

chk('忽略停用词', !terms('the of and').includes('the'))
chk('中文按词组切分', terms('用 QKV 计算相关性').includes('计算相关性'))

// ---- queue ---------------------------------------------------------------
const points = [
  point('a', { mastery: 0, reviews: 0 }),
  point('b', { mastery: 1, reviews: 5, lastReviewedAt: new Date(now).toISOString() }),
  point('c', { topics: ['python/basics'] }),
  point('d', { statement: '   ' }),
]
const queue = pickQueue(points, { scope: null, limit: 10, now })
chk('空断言不入队', !queue.some((p) => p.id === 'd'))
chk('新题排在已掌握之前', queue[0].id === 'a', queue.map((p) => p.id).join(','))
chk('按上限截断', pickQueue(points, { scope: null, limit: 1, now }).length === 1)

const scoped = pickQueue(points, { scope: 'ai', limit: 10, now })
chk('范围过滤生效', scoped.every((p) => p.topics.some((t) => t.startsWith('ai'))), scoped.map((p) => p.id).join(','))
chk('范围不包含其它主题', !scoped.some((p) => p.id === 'c'))

// ---- applying an answer --------------------------------------------------
const before = point('x')
const after = applyAnswer(before, 5, now)
chk('答对提升掌握度', after.mastery === 0.3, String(after.mastery))
chk('复习次数加一', after.reviews === 1)
chk('排定下次时间', typeof after.dueAt === 'string' && Date.parse(after.dueAt) > now)
chk('原对象未被修改', before.mastery === 0 && before.reviews === 0)

// ---- questions -----------------------------------------------------------
const question = (id, pointIds, extra = {}) => ({
  id,
  pointIds,
  type: 'explain',
  prompt: `Q ${id}`,
  reference: 'ref',
  origin: 'manual',
  createdAt: '',
  attempts: 0,
  lastScore: null,
  wrongCount: 0,
  bookmarked: false,
  ...extra,
})

const qPoints = [point('p1', { mastery: 0 }), point('p2', { mastery: 1, reviews: 3, lastReviewedAt: new Date(now).toISOString() })]
const qs = [question('q1', ['p1']), question('q2', ['p2'])]
const queueQ = pickQuestionQueue(qs, qPoints, { scope: null, limit: 5, now })
chk('新题排在前面', queueQ[0].id === 'q1', queueQ.map((q) => q.id).join(','))
chk('范围过滤', pickQuestionQueue(qs, qPoints, { scope: 'python', limit: 5, now }).length === 0)
chk('上限截断', pickQuestionQueue(qs, qPoints, { scope: null, limit: 1, now }).length === 1)

chk('答错进错题本', inMistakeBook({ ...qs[1], wrongCount: 1 }) === true)
chk('手动标记进错题本', inMistakeBook({ ...qs[1], bookmarked: true }) === true)
chk('没答错也没标记不进', inMistakeBook(qs[1]) === false)

// ---- bulk import ---------------------------------------------------------
const bankPoints = [
  point('p1', { mastery: 0, name: 'Mean Squared Error', aliases: ['MSE'] }),
  point('p2', { mastery: 0, name: 'Gradient Descent', aliases: [] }),
]
const payload = JSON.stringify({
  version: 1,
  questions: [
    { prompt: 'What does MSE punish?', reference: 'big errors', points: ['MSE'] },
    { prompt: 'What does MSE punish?', reference: 'dupe', points: [] },
    { prompt: 'How does GD step?', reference: 'downhill', points: ['Unknown'] },
  ],
})
const imported = parseQuestionImport(payload, bankPoints, [])
chk('导入去重', imported.questions.length === 2, String(imported.questions.length))
chk('按别名匹配知识点', imported.questions[0].pointIds.join(',') === 'p1')
chk('未知知识点被报告', imported.unknownPoints.join(',') === 'Unknown')
chk('重复计数', imported.duplicates === 1)
chk('坏 JSON 有错误信息', parseQuestionImport('{oops', bankPoints, []).error !== null)
chk('已存在的题不再导入', parseQuestionImport(payload, bankPoints, [imported.questions[0]]).duplicates === 2)

// ---- due filtering -------------------------------------------------------
const dueNow = new Date(now).toISOString()
const later = new Date(now + 3 * 86400000).toISOString()
const duePoints = [
  point('n1', { mastery: 0.2, reviews: 1, dueAt: later }),
  point('n2', { mastery: 0.2, reviews: 1, dueAt: dueNow }),
  point('n3', { mastery: 0, reviews: 0, dueAt: null }),
]
const dueQs = [
  question('dq1', ['n1']),
  question('dq2', ['n2']),
  question('dq3', ['n3']),
]
const dueQueue = pickQuestionQueue(dueQs, duePoints, { scope: null, limit: 10, now })
chk('未到期的题不入队', !dueQueue.some((q) => q.pointIds.includes('n1')), dueQueue.map((q) => q.id).join(','))
chk('到期的题入队', dueQueue.some((q) => q.pointIds.includes('n2')))
chk('新题视为到期', dueQueue.some((q) => q.pointIds.includes('n3')))
const ahead = pickQuestionQueue(dueQs, duePoints, { scope: null, limit: 10, now, onlyDue: false })
chk('可提前练习全部', ahead.length === 3, String(ahead.length))

// ---- a question bound to several points --------------------------------
const multi = question('mq', ['m1', 'm2'])
const multiPoints = [point('m1', { mastery: 0.9, reviews: 2, dueAt: new Date(now + 3 * 86400000).toISOString() }), point('m2', { mastery: 0 })]
const multiQueue = pickQuestionQueue([multi], multiPoints, { scope: null, limit: 5, now })
chk('关联多点的题只要有到期就入队', multiQueue.length === 1)
const idleQueue = pickQuestionQueue([multi], multiPoints, { scope: null, limit: 5, now, onlyDue: true })
chk('两点都未到期则不入队', idleQueue.length === 1)
chk('关联点全部保留', multi.pointIds.length === 2)

// ---- the harness's weak points come first --------------------------------
const recent = new Date(now - 86400000).toISOString()
const wPoints = [
  point('w1', { mastery: 0.3, reviews: 2, lastReviewedAt: recent, dueAt: dueNow }),
  point('w2', { mastery: 0.5, reviews: 2, lastReviewedAt: recent, dueAt: dueNow }),
  point('w3', { mastery: 0.8, reviews: 3, lastReviewedAt: recent, dueAt: later }),
]
const wQs = [question('wq1', ['w1']), question('wq2', ['w2']), question('wq3', ['w3'])]
const plain = pickQuestionQueue(wQs, wPoints, { scope: null, limit: 10, now })
chk('没有薄弱点信息时按掌握度', plain[0].id === 'wq1' && !plain.some((q) => q.id === 'wq3'), plain.map((q) => q.id).join(','))
const weak = [
  { pointId: 'w2', name: 'w2', mastery: 0.5, reasons: ['recent-mistakes', 'misconception'] },
  { pointId: 'w3', name: 'w3', mastery: 0.8, reasons: ['misconception'] },
]
const boosted = pickQuestionQueue(wQs, wPoints, { scope: null, limit: 10, now, weak })
chk('误解和最近答错的点排到前面', boosted[0].id === 'wq2', boosted.map((q) => q.id).join(','))
chk('有误解的点即使没到期也入队', boosted.some((q) => q.id === 'wq3'))
chk('薄弱点不改变范围过滤', pickQuestionQueue(wQs, wPoints, { scope: 'python', limit: 10, now, weak }).length === 0)

for (const [name, ok, detail] of checks) console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
console.log(checks.every(([, ok]) => ok) ? '\nall good' : '\nFAILED')
process.exit(checks.every(([, ok]) => ok) ? 0 : 1)
