import type { AgentTool } from '../agent/types.ts'
import type { LearnerApi } from './api.ts'
import { nameKey } from './types.ts'

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/**
 * What the tutor may suggest for the learner model. In a review the score is
 * Learn's to give; in a chat it is only the tutor's impression, so it is a
 * suggestion the learner accepts or dismisses, and only then becomes evidence.
 */
export function proposeTools(learner: LearnerApi): AgentTool[] {
  const progress = async (input: Record<string, unknown>) => {
    const pointId = str(input.pointId)
    const point = pointId ? await learner.points.get(pointId) : null
    if (!point) throw new Error(`unknown knowledge point "${pointId}" (use find_points for ids)`)
    const score = Number(input.score)
    if (!Number.isFinite(score) || score < 0 || score > 5) throw new Error('"score" must be 0–5')
    const reason = str(input.reason)
    if (!reason) throw new Error('"reason" is required')
    return { point, score: Math.round(score), reason }
  }

  const newPoint = async (input: Record<string, unknown>) => {
    const name = str(input.name)
    const statement = str(input.statement)
    if (!name || !statement) throw new Error('"name" and "statement" are required')
    const key = nameKey(name)
    const existing = (await learner.points.list()).find((point) =>
      [point.name, ...point.aliases].some((alias) => nameKey(alias) === key),
    )
    if (existing) throw new Error(`"${existing.name}" already exists (id ${existing.id}); use it instead`)
    const known = new Set((await learner.topics.list()).map((topic) => topic.id))
    const topics = (Array.isArray(input.topics) ? input.topics : [])
      .filter((id): id is string => typeof id === 'string' && known.has(id))
    const aliases = (Array.isArray(input.aliases) ? input.aliases : [])
      .filter((alias): alias is string => typeof alias === 'string' && alias.trim() !== '')
      .map((alias) => alias.trim())
    return { name, statement, topics, aliases, reason: str(input.reason) || undefined }
  }

  return [
    {
      name: 'propose_progress',
      kind: 'propose',
      description:
        'Suggest recording how well the learner showed they know a knowledge point in this chat, as a ' +
        'score 0–5 (0 no idea, 1 wrong, 2 confused, 3 partly right, 4 mostly right, 5 solid). Only after ' +
        'they answered a question about it themselves, not after you explained it. The learner sees the ' +
        'score and your reason and decides; only then does it count towards their mastery.',
      parameters: {
        type: 'object',
        properties: {
          pointId: { type: 'string', description: 'From find_points' },
          score: { type: 'number', description: '0–5' },
          reason: { type: 'string', description: 'One sentence the learner reads, citing their answer' },
        },
        required: ['pointId', 'score', 'reason'],
      },
      run: async (input) => {
        const { point } = await progress(input)
        return `Shown to the learner for "${point.name}". It counts only if they accept; do not say it was recorded.`
      },
      proposal: {
        view: async (input) => {
          const { point, score, reason } = await progress(input)
          return { title: `${point.name} · ${score}/5`, target: point.name, reason }
        },
        accept: async (input) => {
          const { point, score, reason } = await progress(input)
          await learner.report([{ pointId: point.id, score, at: new Date().toISOString(), source: 'chat', detail: reason }])
        },
      },
    },
    {
      name: 'propose_point',
      kind: 'propose',
      description:
        'Suggest adding a knowledge point the learner met in this chat and that is not in their ' +
        'knowledge points yet (check with find_points first). The learner decides.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          statement: { type: 'string', description: 'What a correct answer must say, one or two sentences' },
          aliases: { type: 'array', items: { type: 'string' } },
          topics: { type: 'array', items: { type: 'string' }, description: 'Existing topic ids (optional)' },
          reason: { type: 'string', description: 'Why it is worth keeping' },
        },
        required: ['name', 'statement'],
      },
      run: async (input) => {
        const { name } = await newPoint(input)
        return `Shown to the learner: "${name}". It is added only if they accept.`
      },
      proposal: {
        view: async (input) => {
          const { name, statement, reason } = await newPoint(input)
          return { title: name, markdown: statement, reason }
        },
        accept: async (input) => {
          const { name, statement, topics, aliases } = await newPoint(input)
          await learner.points.upsert([
            { id: crypto.randomUUID(), name, aliases, statement, topics, createdAt: new Date().toISOString() },
          ])
        },
      },
    },
  ]
}
