/**
 * The tutor's suggestions for the learner model: nothing changes until the
 * learner accepts; accepting a score becomes chat evidence.
 */
import { KnowledgeStore } from '../apps/desktop/src/renderer/src/learner/store.ts'
import { MemoryStore } from '../apps/desktop/src/renderer/src/learner/memory.ts'
import { Learner } from '../apps/desktop/src/renderer/src/learner/api.ts'
import { nameKey } from '../apps/desktop/src/renderer/src/learner/types.ts'
import { proposeTools } from '../apps/desktop/src/renderer/src/learner/proposeTools.ts'

let failed = 0
const chk = (name, ok) => {
  if (!ok) {
    failed += 1
    console.log('FAIL', name)
  }
}
const rejects = async (work) => {
  try {
    await work
    return false
  } catch {
    return true
  }
}

const files = {}
const port = {
  list: async (dir) => {
    const prefix = dir ? `${dir}/` : ''
    return [...new Set(Object.keys(files).filter((n) => n.startsWith(prefix)).map((n) => n.slice(prefix.length).split('/')[0]))]
  },
  read: async (file) => files[file] ?? null,
  write: async (file, contents) => void (files[file] = contents),
  remove: async (file) => void delete files[file],
}
const user = { id: 'leo', name: 'Leo' }
const knowledge = new KnowledgeStore(port, { user, privacy: { ignored: async () => false, setIgnored: async () => {} } })
const learner = new Learner(knowledge, new MemoryStore(port, async () => user), async (name) => ({ ...user, name }))
const api = learner.api('tutor')
await api.topics.upsert([{ key: 'AI', id: 'ai', path: ['AI'], level: 1, pageRel: '', importedAt: '2026-12-01T00:00:00Z' }])
await api.points.upsert([
  { id: 'p1', name: 'Softmax', aliases: ['归一化指数'], statement: '把分数变成概率', topics: ['ai'], createdAt: '2026-12-01T00:00:00Z' },
])
const tools = Object.fromEntries(proposeTools(api).map((tool) => [tool.name, tool]))
chk('两个都是 propose 工具', tools.propose_progress.kind === 'propose' && tools.propose_point.kind === 'propose')

const progress = { pointId: 'p1', score: 4, reason: '能说清 softmax 的作用，但没提数值稳定' }
const said = await tools.propose_progress.run(progress)
chk('run 只返回说明', typeof said === 'string' && said.includes('only if they accept'))
chk('run 之后没有证据', (await api.evidence()).length === 0)
const view = await tools.propose_progress.proposal.view(progress)
chk('卡片标题', view.title === 'Softmax · 4/5' && view.reason === progress.reason)
chk('未知知识点被拒', await rejects(tools.propose_progress.run({ pointId: 'nope', score: 3, reason: 'x' })))
chk('分数越界被拒', await rejects(tools.propose_progress.run({ pointId: 'p1', score: 7, reason: 'x' })))
chk('没有理由被拒', await rejects(tools.propose_progress.run({ pointId: 'p1', score: 3 })))

await tools.propose_progress.proposal.accept(progress)
const evidence = await api.evidence()
chk('采纳后记为 chat 证据', evidence.length === 1 && evidence[0].source === 'chat' && evidence[0].score === 4)
chk('掌握度更新', (await api.state(['p1'])).p1.mastery > 0)

const fresh = { name: 'Layer Norm', statement: '对每个样本的特征做归一化', topics: ['ai', 'missing'], reason: '对话里出现了' }
await tools.propose_point.run(fresh)
chk('run 之后没有新增', (await api.points.list()).length === 1)
chk('已有的名字被拒', await rejects(tools.propose_point.run({ name: '归一化指数', statement: 'x' })))
await tools.propose_point.proposal.accept(fresh)
const added = (await api.points.list()).find((point) => point.name === 'Layer Norm')
chk('采纳后新增，未知主题去掉', added && added.topics.length === 1 && added.topics[0] === 'ai')

// ---- a block in the import format ---------------------------------------
const block = {
  root: 'AI',
  topics: [{ title: 'Transformer', parent: 'AI' }],
  points: [
    { name: 'Multi-Head Attention', statement: '多组注意力并行再拼接', topics: ['AI/Transformer'] },
    { name: 'softmax', statement: '把分数变成和为 1 的概率', topics: ['AI'] },
  ],
}
const batchInput = { payload: block, reason: '今天聊到的 Transformer 结构' }
const before = (await api.points.list()).length
const told = await tools.propose_import.run(batchInput)
chk('导入提议 run 只返回说明', told.includes('1 new points') && told.includes('1 merged') && (await api.points.list()).length === before)
const batchView = await tools.propose_import.proposal.view(batchInput)
chk('导入提议卡片列出主题和知识点', batchView.markdown.includes('AI / Transformer') && batchView.markdown.includes('Multi-Head Attention'))
chk('也接受 JSON 字符串', (await tools.propose_import.run({ payload: JSON.stringify(block) })).includes('new points'))
chk('坏格式被拒', await rejects(tools.propose_import.run({ payload: { points: 'x' } })))
await tools.propose_import.proposal.accept(batchInput)
const afterPoints = await api.points.list()
const mha = afterPoints.find((point) => point.name === 'Multi-Head Attention')
const softmax = afterPoints.find((point) => point.id === 'p1')
chk('采纳后新增主题', (await api.topics.list()).some((topic) => topic.id === 'ai/transformer'))
chk('路径写法转成主题 id', mha && mha.topics.includes('ai/transformer'))
chk('同名按名字合并不重复', afterPoints.filter((point) => nameKey(point.name) === 'softmax').length === 1 && softmax.statement === '把分数变成和为 1 的概率')
chk('再提议同样内容只剩合并', (await tools.propose_import.run(batchInput)).includes('0 new points'))

// ---- prerequisites ---------------------------------------------------------
const prereqBlock = {
  root: 'AI',
  points: [
    { name: 'Self-Attention', statement: 'Q K V 来自同一序列', topics: ['AI/Transformer'], prerequisites: ['归一化指数'] },
    { name: 'Multi-Head Attention', statement: '多组注意力', topics: ['AI/Transformer'], prerequisites: ['Self-Attention', 'Nope'] },
  ],
}
await tools.propose_import.proposal.accept({ payload: prereqBlock })
const byName = Object.fromEntries((await api.points.list()).map((point) => [point.name, point]))
chk('前置写名字或别名，导入后变成 id', byName['Self-Attention'].prerequisites?.[0] === 'p1', JSON.stringify(byName['Self-Attention'].prerequisites))
chk('前置可以指向同一批导入的点，未知名字丢掉', JSON.stringify(byName['Multi-Head Attention'].prerequisites) === JSON.stringify([byName['Self-Attention'].id]))
await tools.propose_import.proposal.accept({ payload: { points: [{ name: 'Multi-Head Attention', statement: '多组注意力', prerequisites: ['Softmax'] }] } })
const mhaAgain = (await api.points.list()).find((point) => point.name === 'Multi-Head Attention')
chk('再次导入时前置合并', mhaAgain.prerequisites.length === 2 && mhaAgain.prerequisites.includes('p1'))
await tools.propose_point.proposal.accept({ name: 'Positional Encoding', statement: '加上位置信息', prerequisites: ['self-attention'] })
const pe = (await api.points.list()).find((point) => point.name === 'Positional Encoding')
chk('单个提议也能带前置', pe.prerequisites?.[0] === byName['Self-Attention'].id)

for (let i = 0; i < 6; i += 1) await api.report([{ pointId: 'p1', score: 5, at: new Date().toISOString(), source: 'learn' }])
await api.report([{ pointId: byName['Multi-Head Attention'].id, score: 1, at: new Date().toISOString(), source: 'learn' }])
const weakNow = await api.weakPoints()
const mhaWeak = weakNow.find((entry) => entry.pointId === byName['Multi-Head Attention'].id)
const shaky = mhaWeak?.shakyPrerequisites?.map((entry) => entry.name) ?? []
chk('薄弱点带出没掌握的前置', shaky.includes('Self-Attention'), JSON.stringify(mhaWeak))
chk('掌握了的前置不算', !shaky.includes('Softmax'), JSON.stringify(shaky))

console.log(failed === 0 ? 'all good' : `${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
