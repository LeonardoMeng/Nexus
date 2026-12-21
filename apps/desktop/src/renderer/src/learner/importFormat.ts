import { nameKey, type KnowledgePoint, type StoredTopic } from './types.ts'
import { mergeByName } from './store.ts'
import { slugifyPath } from './topics.ts'

/**
 * The import format for topics and knowledge points (docs/plugins/learn-import-example.json).
 * The same payload comes from a pasted JSON or from the tutor's propose_import.
 */
export interface ParsedImport {
  points: KnowledgePoint[]
  /** Topics declared in the payload, keyed by their path. */
  topics: StoredTopic[]
  error: string | null
}

/**
 * Reads the prompt's payload.
 *
 * Shape (see docs/plugins/learn-import-example.json):
 *   { "root": "AI", "topics": [{ "title", "parent" }], "points": [{ … }] }
 * Topic ids are slugs of their full path, so a topic can be referenced from a
 * point by writing the path in `topics`.
 */
export function parseImport(raw: string): ParsedImport {
  try {
    const parsed = JSON.parse(raw) as { points?: unknown; topics?: unknown; root?: unknown }
    const list = Array.isArray(parsed?.points) ? parsed.points : Array.isArray(parsed) ? parsed : null
    const rootTitle = typeof parsed?.root === 'string' ? parsed.root : ''

    const topics: StoredTopic[] = []
    if (Array.isArray(parsed?.topics)) {
      const now = new Date().toISOString()
      if (rootTitle) {
        topics.push({
          key: rootTitle,
          id: slugifyPath([rootTitle]),
          path: [rootTitle],
          level: 1,
          pageRel: '',
          importedAt: now,
        })
      }
      for (const entry of parsed.topics as Record<string, unknown>[]) {
        const title = typeof entry.title === 'string' ? entry.title.trim() : ''
        if (!title) continue
        const parent = typeof entry.parent === 'string' ? entry.parent : rootTitle
        const path = [...(parent ? parent.split('/') : []), title]
        topics.push({
          key: path.join('/'),
          id: slugifyPath(path),
          path,
          level: path.length,
          pageRel: '',
          importedAt: now,
          order: typeof entry.order === 'number' ? entry.order : undefined,
        })
      }
    }

    if (!list) {
      return { points: [], topics, error: topics.length > 0 ? null : 'missing "points" array' }
    }

    const now = new Date().toISOString()
    const points: KnowledgePoint[] = []
    for (const item of list as Record<string, unknown>[]) {
      const name = typeof item.name === 'string' ? item.name.trim() : ''
      const statement = typeof item.statement === 'string' ? item.statement.trim() : ''
      if (!name || !statement) continue
      points.push({
        id: crypto.randomUUID(),
        name,
        aliases: Array.isArray(item.aliases)
          ? item.aliases.filter((a): a is string => typeof a === 'string')
          : [],
        statement,
        detail: typeof item.detail === 'string' ? item.detail : undefined,
        topics: Array.isArray(item.topics)
          ? item.topics.filter((a): a is string => typeof a === 'string').map(topicId)
          : [],
        createdAt: now,
        // Names for now; planImport turns them into ids once every point is known.
        ...(Array.isArray(item.prerequisites)
          ? {
              prerequisites: item.prerequisites.filter(
                (a): a is string => typeof a === 'string' && a.trim() !== '',
              ),
            }
          : {}),
      })
    }
    return {
      points,
      topics,
      error: points.length === 0 && topics.length === 0 ? 'no valid entries' : null,
    }
  } catch (error) {
    return { points: [], topics: [], error: error instanceof Error ? error.message : 'invalid JSON' }
  }
}

/** A point's topic may be written as an id or as a path ("AI/Basics"): both become the id. */
const topicId = (value: string): string => slugifyPath(value.split('/'))

/** What an import would do to the current points and topics. */
export interface ImportPlan {
  /** Every point to write (existing ones refreshed, new ones added). */
  points: KnowledgePoint[]
  topics: StoredTopic[]
  created: number
  merged: number
  newTopics: number
}

export function planImport(
  parsed: ParsedImport,
  existing: KnowledgePoint[],
  existingTopics: StoredTopic[],
): ImportPlan {
  const merged = mergeByName(
    existing.map((point) => ({
      ...point,
      aliases: [...point.aliases],
      topics: [...point.topics],
      ...(point.prerequisites ? { prerequisites: [...point.prerequisites] } : {}),
    })),
    parsed.points.map((point) => ({ ...point, prerequisites: undefined })),
  )
  // Prerequisites are written by name (or alias), and may name a point of the same import.
  const byName = new Map<string, string>()
  for (const point of merged.points) {
    for (const name of [point.name, ...point.aliases]) byName.set(nameKey(name), point.id)
  }
  for (const incoming of parsed.points) {
    if (!incoming.prerequisites?.length) continue
    const target = merged.points.find((point) => nameKey(point.name) === nameKey(incoming.name) || point.aliases.some((alias) => nameKey(alias) === nameKey(incoming.name)))
    if (!target) continue
    const ids = incoming.prerequisites
      .map((name) => byName.get(nameKey(name)) ?? (merged.points.some((point) => point.id === name) ? name : undefined))
      .filter((id): id is string => !!id && id !== target.id)
    if (ids.length > 0) target.prerequisites = Array.from(new Set([...(target.prerequisites ?? []), ...ids]))
  }
  const known = new Set(existingTopics.map((topic) => topic.key))
  return {
    points: merged.points,
    topics: parsed.topics,
    created: merged.created,
    merged: merged.merged,
    newTopics: parsed.topics.filter((topic) => !known.has(topic.key)).length,
  }
}
