import type { AgentTool } from '../../agent/types.ts'
import type { MemoryStore } from './memory.ts'

/**
 * The tutor's tools over its memory of the learner. Reading is free; the only
 * write is `remember`, which drops a short note in the inbox for the daily
 * sorting (A3.5) and the person to see. Nothing here edits the memory pages.
 */
export function memoryTools(memory: MemoryStore): AgentTool[] {
  return [
    {
      name: 'recall',
      kind: 'read',
      description:
        'Read your memory pages about the learner for some knowledge points: where they got stuck, ' +
        'misconceptions, explanations that worked. Use find_points first to get point ids.',
      parameters: {
        type: 'object',
        properties: { pointIds: { type: 'array', items: { type: 'string' } } },
        required: ['pointIds'],
      },
      run: async (input) => {
        const ids = Array.isArray(input.pointIds) ? input.pointIds.filter((id) => typeof id === 'string') : []
        const out = []
        for (const id of ids.slice(0, 10)) {
          const page = await memory.point(id as string).catch(() => null)
          out.push(page ? page : { pointId: id, missing: true })
        }
        return out
      },
    },
    {
      name: 'search_memory',
      kind: 'read',
      description:
        'Search everything you remember about the learner (overview, profile, point pages, unsorted ' +
        'notes) for words. Returns matching lines.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string', description: 'Words that must all appear' } },
        required: ['query'],
      },
      run: async (input) => memory.search(String(input.query ?? '')),
    },
    {
      name: 'remember',
      kind: 'propose',
      description:
        'Note one fact about the learner worth keeping for later conversations: a sticking point, a ' +
        'misconception, an explanation that worked, a preference. Only what cannot be read off the ' +
        'notes or their review scores. One short sentence, with evidence. It goes to an inbox that ' +
        'is sorted into memory later; the learner can see and delete it.',
      parameters: {
        type: 'object',
        properties: {
          note: { type: 'string', description: 'The fact, one sentence' },
          pointId: { type: 'string', description: 'The knowledge point it is about (optional)' },
        },
        required: ['note'],
      },
      run: async (input) => {
        const entry = await memory.remember(String(input.note ?? ''), {
          by: 'tutor',
          ...(typeof input.pointId === 'string' ? { pointId: input.pointId } : {}),
        })
        return { saved: true, id: entry.id }
      },
    },
  ]
}
