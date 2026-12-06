import { insertSection } from '../apps/desktop/src/renderer/src/agent/noteEdit.ts'

let failed = 0
const chk = (name, ok) => {
  if (!ok) {
    failed += 1
    console.log('FAIL', name)
  }
}

const note = ['# 注意力', '', '开头', '', '## Q K V', '', '旧内容', '', '### 细节', '', '更细', '', '## 多头', '', '多头内容', ''].join('\n')

const end = insertSection(note, '新增一段')
chk('不指定标题时加到末尾', end.trimEnd().endsWith('多头内容\n\n新增一段'))

const under = insertSection(note, '补充', 'Q K V')
chk('加到该节末尾（子标题之后、下一个同级标题之前）', under.indexOf('补充') > under.indexOf('更细') && under.indexOf('补充') < under.indexOf('## 多头'))

const numbered = insertSection('## 1. Self-Attention\n\n内容\n\n## 2. 其他\n', 'X', 'self-attention')
chk('标题匹配忽略编号和大小写', numbered.indexOf('X') < numbered.indexOf('## 2.'))

const last = insertSection(note, '尾部', '多头')
chk('最后一节加到文末', last.trimEnd().endsWith('多头内容\n\n尾部'))

const missing = insertSection(note, '找不到', '不存在的标题')
chk('标题不存在时加到末尾', missing.trimEnd().endsWith('找不到'))

const fenced = insertSection('## A\n\n```bash\n# 不是标题\n```\n\n## B\n', 'Y', 'A')
chk('代码块里的 # 不算标题', fenced.indexOf('Y') > fenced.indexOf('不是标题') && fenced.indexOf('Y') < fenced.indexOf('## B'))

chk('空笔记', insertSection('', '第一段') === '第一段\n')
chk('空内容不改', insertSection(note, '   ') === note)

console.log(failed === 0 ? 'all good' : `${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
