import type { AgentTool } from '../../agent/types.ts'
import type { PointStore } from './store.ts'
import { nameKey } from './types.ts'

/**
 * Read-only tools over the Learn data: what the knowledge base holds and how
 * well the current person knows it. Nothing here writes.
 */
export function learnTools(open: () => Promise<PointStore>): AgentTool[] {
  return [
    {
      name: 'find_points',
      kind: 'read',
      description:
        'Find knowledge points already in the bank, by words in their name, aliases or statement, ' +
        'and/or by the page their topics come from.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Words to match (optional)' },
          pageRel: { type: 'string', description: 'Only points whose topics come from this page (optional)' },
        },
      },
      run: async (input) => {
        const query = typeof input.query === 'string' ? nameKey(input.query) : ''
        const pageRel = typeof input.pageRel === 'string' ? input.pageRel : ''
        const store = await open()
        const [points, topics] = [await store.all(), await store.allTopics()]
        const onPage = new Set(topics.filter((topic) => topic.pageRel === pageRel).map((topic) => topic.id))
        return points
          .filter((point) => {
            const text = nameKey([point.name, ...point.aliases, point.statement].join(' '))
            const byQuery = !query || text.includes(query)
            const byPage = !pageRel || point.topics.some((id) => onPage.has(id))
            return byQuery && byPage
          })
          .slice(0, 25)
          .map(({ id, name, aliases, statement, topics: ids }) => ({ id, name, aliases, statement, topics: ids }))
      },
    },
    {
      name: 'learner_state',
      kind: 'read',
      description:
        "The current learner's progress on some knowledge points: mastery (0–1), reviews, " +
        'when next due, and the last few scores (0–5).',
      parameters: {
        type: 'object',
        properties: { pointIds: { type: 'array', items: { type: 'string' } } },
        required: ['pointIds'],
      },
      run: async (input) => {
        const ids = Array.isArray(input.pointIds) ? input.pointIds.filter((id) => typeof id === 'string') : []
        const store = await open()
        const out = []
        for (const id of ids.slice(0, 25)) {
          const point = await store.get(id as string)
          if (!point) continue
          const recent = await store.history(point.id, 3)
          out.push({
            id: point.id,
            name: point.name,
            mastery: Math.round(point.mastery * 100) / 100,
            reviews: point.reviews,
            lastReviewedAt: point.lastReviewedAt,
            dueAt: point.dueAt,
            recentScores: recent.map((entry) => entry.score),
          })
        }
        return out
      },
    },
  ]
}
