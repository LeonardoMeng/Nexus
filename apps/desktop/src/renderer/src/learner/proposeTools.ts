import type { AgentTool } from '../agent/types.ts'
import type { LearnerApi } from './api.ts'
import { nameKey } from './types.ts'
import { parseImport, planImport } from './importFormat.ts'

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
    const all = await learner.points.list()
    const prerequisites = (Array.isArray(input.prerequisites) ? input.prerequisites : []).flatMap((value) => {
      if (typeof value !== 'string') return []
      const hit = all.find((point) => point.id === value || [point.name, ...point.aliases].some((alias) => nameKey(alias) === nameKey(value)))
      return hit ? [hit.id] : []
    })
    return { name, statement, topics, aliases, prerequisites, reason: str(input.reason) || undefined }
  }

  const batch = async (input: Record<string, unknown>) => {
    const raw = typeof input.payload === 'string' ? input.payload : JSON.stringify(input.payload ?? null)
    const parsed = parseImport(raw)
    if (parsed.error) throw new Error(`payload: ${parsed.error}`)
    const plan = planImport(parsed, await learner.points.list(), await learner.topics.list())
    if (plan.created === 0 && plan.merged === 0 && plan.newTopics === 0) throw new Error('nothing new to add')
    return { parsed, plan, reason: str(input.reason) || undefined }
  }

  return [
    {
      name: 'propose_import',
      kind: 'propose',
      description:
        'Suggest adding a block of topics and knowledge points that came up in this chat, in the same ' +
        'JSON the learner imports by hand: {"root": "<top topic>", "topics": [{"title", "parent"}], ' +
        '"points": [{"name", "statement", "aliases"?, "detail"?, "topics": ["<topic path, e.g. AI/Basics>"], ' +
        '"prerequisites"?: ["<name of a point to understand first>"]}]}. ' +
        'Reuse existing topics (check find_points and their topics first); points with a known name or ' +
        'alias are merged, not duplicated. The learner sees what would be added and decides. Prefer it ' +
        'over propose_point when there are several points or new topics.',
      parameters: {
        type: 'object',
        properties: {
          payload: { type: 'object', description: 'The import JSON (root, topics, points)' },
          reason: { type: 'string', description: 'One sentence: what this covers' },
        },
        required: ['payload'],
      },
      run: async (input) => {
        const { plan } = await batch(input)
        return (
          `Shown to the learner: ${plan.newTopics} new topics, ${plan.created} new points, ` +
          `${plan.merged} merged. It is added only if they accept.`
        )
      },
      proposal: {
        view: async (input) => {
          const { parsed, plan, reason } = await batch(input)
          const topics = parsed.topics.map((topic) => `- ${topic.path.join(' / ')}`)
          const points = parsed.points.map((point) => `- **${point.name}**: ${point.statement}`)
          return {
            title: `+${plan.newTopics} topics · +${plan.created} points · ${plan.merged} merged`,
            reason,
            markdown: [...topics, ...(topics.length && points.length ? [''] : []), ...points].join('\n'),
          }
        },
        accept: async (input) => {
          const { plan } = await batch(input)
          if (plan.topics.length > 0) await learner.topics.upsert(plan.topics)
          if (plan.points.length > 0) await learner.points.upsert(plan.points)
        },
      },
    },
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
          prerequisites: {
            type: 'array',
            items: { type: 'string' },
            description: 'Names of existing points one must understand first (optional)',
          },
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
          const { name, statement, topics, aliases, prerequisites } = await newPoint(input)
          await learner.points.upsert([
            {
              id: crypto.randomUUID(),
              name,
              aliases,
              statement,
              topics,
              ...(prerequisites.length > 0 ? { prerequisites } : {}),
              createdAt: new Date().toISOString(),
            },
          ])
        },
      },
    },
  ]
}
