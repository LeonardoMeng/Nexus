/**
 * The study model behind the MCP service: seeding from Learn, cell states
 * from probes (no inference across levels, misconceptions clear only when
 * answered alone), openers, sessions written back as notes.
 *
 *   npm run test:study
 */
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { importLegacy } from '../apps/desktop/src/main/study/importLegacy.ts'
import { cellsOf, misconceptionsOf, openersFor } from '../apps/desktop/src/main/study/mastery.ts'
import { StudyStore } from '../apps/desktop/src/main/study/store.ts'
import { StudyService } from '../apps/desktop/src/main/study/service.ts'
import { applyNoteEdits, hashText } from '../apps/desktop/src/main/study/noteEdit.ts'

const checks = []
const chk = (name, ok, detail = '') => checks.push([name, ok, detail])

// -- import ---------------------------------------------------------------------
const seeded = importLegacy({
  points: [
    { id: 'att', name: 'Attention', aliases: ['注意力'], statement: 'Weighted sum of values.', topics: ['ai/transformers'] },
    { id: 'sm', name: 'Softmax', topics: [] },
    { name: 'no id' },
  ],
  headings: [{ id: 'ai/transformers', path: ['AI', 'Transformers'], pageRel: 'AI/Transformers.md' }],
  questions: [
    { id: 'q1', pointIds: ['att'], type: 'explain', prompt: 'Why divide by √d_k?', reference: 'Keeps softmax from saturating.' },
    { id: 'q2', pointIds: ['sm'], type: 'cloze', prompt: 'softmax turns logits into ___', rubric: [{ text: 'a probability distribution' }] },
    { id: 'q3', pointIds: ['gone'], prompt: 'orphan' },
  ],
  now: '2026-12-01T00:00:00.000Z',
})
chk('知识点导入为知识点', seeded.topics.length === 2 && seeded.topics[0].status === 'confirmed')
chk('导入带上笔记和分组', seeded.topics[0].noteRels[0] === 'AI/Transformers.md' && seeded.topics[0].group === 'AI / Transformers')
chk('题库导入为经典题', seeded.classics.length === 2)
chk('参考答案和得分点变成要点', seeded.classics[0].keyPoints[0].startsWith('Keeps') && seeded.classics[1].keyPoints[0] === 'a probability distribution')
chk('题型映射布鲁姆层级', seeded.classics[0].bloom === 'understand' && seeded.classics[1].bloom === 'remember')

// -- cells ------------------------------------------------------------------------
let t = 0
const at = () => new Date(Date.UTC(2026, 11, 1, 0, 0, t++)).toISOString()
const probe = (bloom, outcome, extra = {}) => ({
  id: `p${t}`, sessionId: 's', topicId: 'att', bloom, question: `${bloom}?`, outcome, hintLevel: 0, uncertain: false, at: at(), ...extra,
})
const probes = [probe('analyze', 'independent')]
let cells = cellsOf('att', probes)
chk('没有证据是未知', cells.find((c) => c.bloom === 'remember').status === 'unknown')
chk('高层级答对不推断低层级', cells.find((c) => c.bloom === 'analyze').status === 'solid' && cells.filter((c) => c.status === 'unknown').length === 5)

probes.push(probe('understand', 'scaffolded'))
chk('拆解后答对是薄弱', cellsOf('att', probes).find((c) => c.bloom === 'understand').status === 'weak')
probes.push(probe('understand', 'light_hint'))
chk('最近一条轻提示答对是扎实', cellsOf('att', probes).find((c) => c.bloom === 'understand').status === 'solid')

const mis = probe('remember', 'wrong', { id: 'm1', misconception: 'Q/K 说反' })
probes.push(mis)
probes.push(probe('remember', 'light_hint', { resolvesMisconception: 'm1' }))
cells = cellsOf('att', probes)
chk('提示后答对不解除误解', cells.find((c) => c.bloom === 'remember').status === 'weak' && misconceptionsOf(probes)[0].resolvedBy === null)
probes.push(probe('remember', 'independent', { resolvesMisconception: 'm1' }))
cells = cellsOf('att', probes)
chk('独立答对才解除误解', cells.find((c) => c.bloom === 'remember').status === 'solid' && misconceptionsOf(probes)[0].resolvedBy !== null)

const openProbes = [probe('understand', 'wrong', { id: 'm2', misconception: 'RNN 不能一词多义' }), probe('apply', 'told')]
const openers = openersFor({
  topicId: 'att',
  cells: cellsOf('att', openProbes),
  misconceptions: misconceptionsOf(openProbes),
  probes: openProbes,
  sessions: [{ id: 's0', topicId: 'att', mode: 'socratic', startedAt: at(), endedAt: at(), summary: '', nextOpeners: ['为什么除以 √d_k'], noteRel: null }],
  classics: [{ id: 'q1', topicIds: ['att'], prompt: 'QKV 分别是什么', bloom: 'remember', keyPoints: [] }],
})
chk('开场题顺序：误解、薄弱、上次计划、未知', openers.map((o) => o.reason).join() === 'verify_misconception,weak,planned_last_time,unknown_level,unknown_level,unknown_level,unknown_level')
chk('未知层级优先用经典题', openers[3].classicQuestionId === 'q1')

// -- store + service on disk ----------------------------------------------------------
const root = await mkdtemp(join(tmpdir(), 'nexus-study-'))
await mkdir(join(root, '.nexus', 'learner'), { recursive: true })
await mkdir(join(root, '.nexus', 'plugins', 'learn'), { recursive: true })
await writeFile(join(root, '.nexus', 'learner', 'points.json'), JSON.stringify({ version: 1, points: [{ id: 'att', name: 'Attention', topics: [] }] }))
await writeFile(join(root, '.nexus', 'learner', 'topics.json'), JSON.stringify({ version: 1, topics: [] }))
await writeFile(join(root, '.nexus', 'plugins', 'learn', 'questions.json'), JSON.stringify({ version: 1, questions: [{ id: 'q1', pointIds: ['att'], type: 'explain', prompt: 'Why √d_k?', reference: 'r', attempts: 9, lastScore: 5 }] }))

const written = []
const notes = {
  search: async () => [],
  read: async () => null,
  write: async (input) => {
    written.push(input)
    return { relPath: `${input.parent}/${input.title}.md`, created: true }
  },
}
const store = new StudyStore({ root, userId: 'u1' })
chk('空目录时从 Learn 导入', (await store.init()).imported?.topics === 1 && (await store.classics()).length === 1)
chk('旧得分不迁移', (await store.probes()).length === 0 && !('attempts' in (await store.classics())[0]))

const service = new StudyService(store, notes)
const ctx = await service.learningContext('attention')
chk('按名字找到知识点', ctx.found && ctx.mastery.every((c) => c.status === 'unknown'))
chk('经典题出现在开场题里', ctx.suggested_openers.some((o) => o.classicQuestionId === 'q1'))
chk('找不到时给提示', (await service.learningContext('transformer')).found === false)

const started = await service.startSession('attention', 'socratic')
const r1 = await service.recordProbe({ sessionId: started.session_id, bloom: 'analyze', question: '少了 V 会怎样', outcome: 'independent' })
chk('记录后返回重算的格子', r1.cell.status === 'solid' && r1.changes[0]?.to === 'solid')
const r2 = await service.recordProbe({ sessionId: started.session_id, bloom: 'remember', question: 'Q 和 K 属于谁', outcome: 'wrong', misconception: 'Q/K 说反' })
chk('误解得到 id', r2.misconception_id === r2.probe_id)

const fresh = await service.startSession('Positional Encoding', 'socratic')
chk('新知识点作为候选加入', fresh.topic_created_as_candidate && fresh.topic.status === 'candidate')

const ended = await service.endSession({ sessionId: started.session_id, summary: '扎实：V 的作用。薄弱：Q/K。', nextOpeners: ['为什么除以 √d_k'] })
chk('收尾写回一篇笔记', written.length === 1 && written[0].parent === 'Study Sessions' && written[0].content.includes('Q/K 说反'))
chk('收尾返回状态变化', ended.probes_recorded === 2 && ended.changes.length === 2)
const again = await service.learningContext('attention')
chk('下次开场先验证误解，再用上次计划', again.suggested_openers[0].reason === 'verify_misconception' && again.suggested_openers.some((o) => o.text === '为什么除以 √d_k'))
let threw = false
try {
  await service.recordProbe({ sessionId: started.session_id, bloom: 'apply', question: 'x', outcome: 'independent' })
} catch {
  threw = true
}
chk('已结束的对话不能再记录', threw)
const lines = (await readFile(join(root, '.nexus', 'study', 'users', 'u1', 'probes.jsonl'), 'utf8')).trim().split('\n')
chk('证据只追加到个人目录', lines.length === 2)

// -- local note edits --------------------------------------------------------------
const styled = [
  '---',
  'title: Attention',
  'tags: [ai,  transformer]   # odd spacing on purpose',
  '---',
  '',
  '> [!note] 我的风格',
  '',
  '## 📄 [Self-Attention](<AI/Self-Attention.md>)',
  '',
  '* Q 来自当前词',
  '* K、V 来自所有词',
  '',
  '```python',
  '# not a heading',
  'scores = q @ k.T',
  '```',
  '',
  '## Multi-Head',
  '',
  '多个头看不同的子空间。',
  '',
].join('\n')
const appended = applyNoteEdits(styled, [{ op: 'append_to_section', heading: 'Self-Attention', text: '* ⚠️ Q 属于发出查询的词，别和 K 说反' }])
chk('按标题追加到小节末尾（下一个同级标题之前）', appended.text.includes('```\n* ⚠️ Q 属于发出查询的词，别和 K 说反\n\n## Multi-Head'))
const expected = styled.replace('```\n\n## Multi', '```\n* ⚠️ Q 属于发出查询的词，别和 K 说反\n\n## Multi')
chk('其余内容逐字节不变（含 frontmatter）', appended.text === expected)
chk('代码块里的 # 不算标题', applyNoteEdits(styled, [{ op: 'append_to_section', heading: 'Multi-Head', text: '\n补充' }]).text.endsWith('多个头看不同的子空间。\n\n补充\n'))
const replaced = applyNoteEdits(styled, [{ op: 'replace', find: '多个头看不同的子空间。', text: '多个头各自在不同的子空间里算注意力。' }])
chk('替换一段', replaced.text === styled.replace('多个头看不同的子空间。', '多个头各自在不同的子空间里算注意力。') && replaced.previews[0].removed.length === 1)
let refused = 0
for (const edits of [[{ op: 'replace', find: '来自', text: 'x' }], [{ op: 'insert_after', anchor: '不存在', text: 'x' }], [{ op: 'replace', find: 'title: Attention', text: 'x' }]]) {
  try { applyNoteEdits(styled, edits) } catch { refused++ }
}
chk('不唯一、找不到、改 frontmatter 都拒绝', refused === 3)

let disk = styled
const editService = new StudyService(store, {
  ...notes,
  readRaw: async () => ({ relPath: 'Attention.md', text: disk }),
  writeRaw: async (_rel, text) => { disk = text },
})
const edits = [{ op: 'insert_after', anchor: '* Q 来自当前词', text: '* 误解：Q/K 说反' }]
const pv = await editService.editNote({ ref: 'Attention', edits })
chk('默认只预览不写入', pv.applied === false && disk === styled && pv.changes[0].added[0] === '* 误解：Q/K 说反')
disk = styled + '\n手动改了一行\n'
let stale = false
try { await editService.editNote({ ref: 'Attention', edits, apply: true, baseHash: pv.base_hash }) } catch { stale = true }
chk('预览后笔记变了就拒绝写入', stale)
disk = styled
const done = await editService.editNote({ ref: 'Attention', edits, apply: true, baseHash: hashText(styled) })
chk('确认后写入', done.applied && disk.includes('* Q 来自当前词\n* 误解：Q/K 说反\n* K、V'))

for (const [name, ok, detail] of checks) console.log(`${ok ? '✓' : '✗'} ${name}${!ok && detail ? ' — ' + detail : ''}`)
console.log(checks.every(([, ok]) => ok) ? '\nall good' : '\nFAILED')
process.exit(checks.every(([, ok]) => ok) ? 0 : 1)
