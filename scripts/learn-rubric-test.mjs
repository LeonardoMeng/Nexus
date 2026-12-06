/**
 * Scoring by rubric: verdicts per scoring point, required words checked by
 * code, the score and the per-point scores computed from them.
 *
 *   npm run test:learn
 */
import { asVerdict, localVerdict, missingTerms, scoreRubric } from '../apps/desktop/src/renderer/src/plugins/learn/rubric.ts'
import { parseQuestionImport } from '../apps/desktop/src/renderer/src/plugins/learn/questionImport.ts'

let failed = 0
const chk = (name, ok, detail = '') => {
  if (!ok) {
    failed += 1
    console.log('FAIL', name, detail)
  }
}

const rubric = [
  { id: 'r1', text: 'Writes softmax(QKᵀ/√d_k)V', mustInclude: ['softmax', '√d_k'], pointId: 'sdpa' },
  { id: 'r2', text: 'Dividing by √d_k keeps dot products from growing too large', pointId: 'sdpa' },
  { id: 'r3', text: 'Otherwise softmax saturates and gradients vanish', pointId: 'softmax' },
]
const v = (r1, r2, r3) => ({ r1: { verdict: r1 }, r2: { verdict: r2 }, r3: { verdict: r3 } })
const full = 'Attention = softmax(QK^T / √d_k) V; scaling keeps the dot products small so softmax does not saturate.'

const all = scoreRubric(rubric, v('yes', 'yes', 'yes'), full, ['sdpa', 'softmax'])
chk('全部答到 5 分', all.score === 5, String(all.score))
const none = scoreRubric(rubric, v('no', 'no', 'no'), full, ['sdpa', 'softmax'])
chk('全部没答到 0 分', none.score === 0)
const mixed = scoreRubric(rubric, v('yes', 'partial', 'no'), full, ['sdpa', 'softmax'])
chk('部分得分按条计算', mixed.score === Math.round((1.5 / 3) * 5), String(mixed.score))
chk('按知识点分别给分', mixed.byPoint.sdpa === 4 && mixed.byPoint.softmax === 0, JSON.stringify(mixed.byPoint))
chk('同样的判定得同样的分', JSON.stringify(scoreRubric(rubric, v('yes', 'partial', 'no'), full, ['sdpa', 'softmax'])) === JSON.stringify(mixed))

const noFormula = 'You scale the scores so they stay small and softmax does not saturate.'
const capped = scoreRubric(rubric, v('yes', 'yes', 'yes'), noFormula, ['sdpa'])
chk('缺必需词最多半分', capped.items[0].verdict === 'partial' && capped.items[0].missingTerms.includes('√d_k'))
chk('必需词忽略大小写和空格', missingTerms('SoftMax( QK / √ d_k )', ['softmax', '√d_k']).length === 0)
chk('空白回答全部判没答到', scoreRubric(rubric, v('yes', 'yes', 'yes'), '   ', ['sdpa']).score === 0)
chk('未知判定算没答到', asVerdict('maybe') === 'no' && asVerdict('partial') === 'partial')
chk('模型漏掉的条目算没答到', scoreRubric(rubric, { r1: { verdict: 'yes' } }, full, ['sdpa']).items[2].verdict === 'no')

const weighted = scoreRubric(
  [{ id: 'a', text: 'main idea', weight: 3 }, { id: 'b', text: 'detail' }],
  { a: { verdict: 'yes' }, b: { verdict: 'no' } },
  'x',
  ['p'],
)
chk('权重', weighted.score === 4, String(weighted.score))
chk('没有专属条目的知识点用整题分', weighted.byPoint.p === weighted.score)

chk('本地判定：措辞覆盖多', localVerdict('dividing by sqrt keeps dot products from growing too large', rubric[1]) === 'yes')
chk('本地判定：没提到', localVerdict('no idea', rubric[1]) === 'no')

const points = [
  { id: 'sdpa', name: 'Scaled Dot-Product Attention', aliases: [] },
  { id: 'softmax', name: 'Softmax', aliases: [] },
]
const payload = JSON.stringify({
  questions: [
    {
      prompt: 'Why divide by √d_k?',
      reference: 'To keep softmax from saturating.',
      points: ['Scaled Dot-Product Attention', 'Softmax'],
      rubric: [
        { text: 'Writes the formula', mustInclude: ['√d_k'], point: 'Scaled Dot-Product Attention', weight: 2 },
        'Mentions saturation',
        { text: '' },
        { text: 'Unknown point', point: 'Nope' },
      ],
    },
  ],
})
const parsed = parseQuestionImport(payload, points, [])
const q = parsed.questions[0]
chk('导入得分点', q.rubric.length === 3, JSON.stringify(q.rubric))
chk('得分点按名字对上知识点', q.rubric[0].pointId === 'sdpa' && q.rubric[0].weight === 2 && q.rubric[0].mustInclude[0] === '√d_k')
chk('字符串写法也行', q.rubric[1].text === 'Mentions saturation' && !q.rubric[1].pointId)
chk('未知知识点的得分点算整题', q.rubric[2].text === 'Unknown point' && !q.rubric[2].pointId)
chk('没有得分点的题照旧', parseQuestionImport(JSON.stringify({ questions: [{ prompt: 'p', reference: 'r' }] }), points, []).questions[0].rubric === undefined)

console.log(failed === 0 ? 'all good' : `${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
