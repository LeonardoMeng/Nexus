import type { AgentTool } from '../../agent/types.ts'
import type { PluginHostApi } from '../types'
import { parseQuestionImport } from './questionImport.ts'
import { learnChanged, sharedLearnStore } from './storeFactory.ts'

/**
 * What Learn offers the tutor: suggesting questions for its bank. A knowledge
 * point without a question is never reviewed, so after teaching something new
 * the tutor can propose how to test it. Nothing is added until the learner
 * accepts.
 */
export function learnTools(api: PluginHostApi): AgentTool[] {
  const plan = async (input: Record<string, unknown>) => {
    const store = sharedLearnStore(api)
    await store.init()
    const raw = typeof input.payload === 'string' ? input.payload : JSON.stringify(input.payload ?? null)
    const parsed = parseQuestionImport(raw, await store.all(), await store.allQuestions())
    if (parsed.error) throw new Error(`payload: ${parsed.error}`)
    const bound = parsed.questions.filter((question) => question.pointIds.length > 0)
    if (bound.length === 0) {
      throw new Error(
        parsed.unknownPoints.length > 0
          ? `no question names a known knowledge point (unknown: ${parsed.unknownPoints.join(', ')}); use find_points, or propose the points first`
          : 'nothing new: every question is already in the bank',
      )
    }
    return { questions: bound, unknown: parsed.unknownPoints, duplicates: parsed.duplicates, reason: typeof input.reason === 'string' ? input.reason.trim() : '' }
  }

  return [
    {
      name: 'propose_questions',
      kind: 'propose',
      description:
        "Suggest review questions for Learn's question bank, so the knowledge points just discussed get " +
        'reviewed later. Same JSON as the manual question import: {"questions": [{"prompt", "reference", ' +
        '"points": ["<knowledge point name>"], "rubric": [{"text": "<one scoring point>", "point"?: ' +
        '"<point name>", "mustInclude"?: ["<word that must appear literally>"]}]}]}. Give each question ' +
        '2–4 scoring points that a full answer must cover; use mustInclude only for formulas or terms that ' +
        'cannot be paraphrased. Points must already exist (find_points). The learner decides.',
      parameters: {
        type: 'object',
        properties: {
          payload: { type: 'object', description: 'The question import JSON' },
          reason: { type: 'string', description: 'One sentence: what these questions check' },
        },
        required: ['payload'],
      },
      run: async (input) => {
        const { questions, unknown, duplicates } = await plan(input)
        return (
          `Shown to the learner: ${questions.length} questions` +
          (duplicates ? `, ${duplicates} already in the bank` : '') +
          (unknown.length ? `; unknown points ignored: ${unknown.join(', ')}` : '') +
          '. They are added only if the learner accepts.'
        )
      },
      proposal: {
        view: async (input) => {
          const { questions, reason } = await plan(input)
          const markdown = questions
            .map((question, index) =>
              [
                `${index + 1}. **${question.prompt}**`,
                ...(question.rubric ?? []).map((item) => `   - ${item.text}`),
              ].join('\n'),
            )
            .join('\n')
          return { title: `+${questions.length} questions`, markdown, ...(reason ? { reason } : {}) }
        },
        accept: async (input) => {
          const { questions } = await plan(input)
          await sharedLearnStore(api).upsertQuestions(questions)
          learnChanged()
        },
      },
    },
  ]
}
