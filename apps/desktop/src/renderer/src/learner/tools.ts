import type { AgentTool } from '../agent/types.ts'
import type { LearnerApi } from './api.ts'

/**
 * Read-only tools over the learner model: what there is to know and how well
 * this person knows it. Nothing here writes.
 */
export function learnerTools(learner: LearnerApi): AgentTool[] {
  return [
    {
      name: 'find_points',
      kind: 'read',
      description:
        'Find knowledge points by words in their name, aliases or statement, and/or by the page ' +
        'their topics come from.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Words to match (optional)' },
          pageRel: { type: 'string', description: 'Only points whose topics come from this page (optional)' },
        },
      },
      run: async (input) => {
        const query = typeof input.query === 'string' ? input.query : ''
        const pageRel = typeof input.pageRel === 'string' ? input.pageRel : ''
        let points = query ? await learner.points.find(query) : await learner.points.list()
        if (pageRel) {
          const onPage = new Set((await learner.points.onPage(pageRel)).map((point) => point.id))
          points = points.filter((point) => onPage.has(point.id))
        }
        const names = new Map((await learner.points.list()).map((point) => [point.id, point.name]))
        return points.slice(0, 25).map(({ id, name, aliases, statement, topics, prerequisites }) => ({
          id,
          name,
          aliases,
          statement,
          topics,
          ...(prerequisites?.length ? { prerequisites: prerequisites.map((pid) => names.get(pid) ?? pid) } : {}),
        }))
      },
    },
    {
      name: 'learner_state',
      kind: 'read',
      description:
        "The learner's mastery (0–1) of some knowledge points, how much evidence it rests on, and " +
        'the last few scores (0–5) with where they came from (review, chat).',
      parameters: {
        type: 'object',
        properties: { pointIds: { type: 'array', items: { type: 'string' } } },
        required: ['pointIds'],
      },
      run: async (input) => {
        const ids = (Array.isArray(input.pointIds) ? input.pointIds : [])
          .filter((id): id is string => typeof id === 'string')
          .slice(0, 25)
        const state = await learner.state(ids)
        const out = []
        for (const id of ids) {
          const point = await learner.points.get(id)
          if (!point) continue
          const recent = await learner.evidence({ pointId: id, limit: 3 })
          out.push({
            id,
            name: point.name,
            mastery: Math.round((state[id]?.mastery ?? 0) * 100) / 100,
            evidence: state[id]?.evidence ?? 0,
            lastSeenAt: state[id]?.lastSeenAt ?? null,
            recent: recent.map((entry) => ({ score: entry.score, source: entry.source, at: entry.at.slice(0, 10) })),
            ...(point.prerequisites?.length
              ? {
                  prerequisites: await Promise.all(
                    point.prerequisites.map(async (pid) => {
                      const prerequisite = await learner.points.get(pid)
                      const known = (await learner.state([pid]))[pid]
                      return {
                        id: pid,
                        name: prerequisite?.name ?? pid,
                        mastery: known && known.evidence > 0 ? Math.round(known.mastery * 100) / 100 : null,
                      }
                    }),
                  ),
                }
              : {}),
          })
        }
        return out
      },
    },
    {
      name: 'weak_points',
      kind: 'read',
      description:
        'Knowledge points the learner is weak on right now, weakest first, with reasons (low mastery, ' +
        'recent mistakes, a misconception noted in memory) and their shaky prerequisites (weak or never ' +
        'seen), which may be the real gap. Optionally only those of one page.',
      parameters: {
        type: 'object',
        properties: { pageRel: { type: 'string', description: 'Only this page (optional)' } },
      },
      run: async (input) =>
        learner.weakPoints({ limit: 15, ...(typeof input.pageRel === 'string' ? { pageRel: input.pageRel } : {}) }),
    },
  ]
}
