import type { HeadingItem } from '@nl/core'
import type { Point, StoredTopic } from './types.ts'

/**
 * Topics come from the notes, never from the plugin.
 *
 * A topic is a heading (H1–H3) in the workspace: people organise the notes,
 * the plugin only reads the structure. Topic ids are derived from the heading
 * path so they survive edits elsewhere in the file.
 */
export interface Topic {
  /** Stable identity (page + heading text); `id` is the display slug. */
  key: string
  id: string
  title: string
  /** Page title first, then the heading chain. */
  path: string[]
  pageRel: string
  level: number
}

export interface TopicSource {
  relPath: string
  title: string
  headings: HeadingItem[]
}

export function slugifyPath(parts: string[]): string {
  return parts
    .map((part) =>
      part
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, ''),
    )
    .filter(Boolean)
    .join('/')
}

/**
 * Build the topic list from every page's headings.
 *
 * Headings are stacked: an H3 belongs to the H2 above it, so the topic path is
 * the full chain — that is what makes two notes' "Attention Mechanism" distinct
 * while the *points* underneath them can still be shared.
 */
export function buildTopics(sources: TopicSource[]): Topic[] {
  const topics: Topic[] = []
  const seen = new Set<string>()

  for (const source of sources) {
    const stack: { level: number; title: string }[] = []

    for (const heading of source.headings) {
      if (heading.level < 1 || heading.level > 3) continue
      while (stack.length > 0 && stack[stack.length - 1].level >= heading.level) stack.pop()
      stack.push({ level: heading.level, title: heading.text.trim() })
      if (!heading.text.trim()) continue

      const chain = stack.map((entry) => entry.title)
      const path = [source.title, ...chain]
      const id = slugifyPath(path)
      if (seen.has(id)) continue
      seen.add(id)
      topics.push({
        key: topicKey(source.relPath, chain[chain.length - 1]),
        id,
        title: chain[chain.length - 1],
        path,
        pageRel: source.relPath,
        level: heading.level,
      })
    }
  }

  return topics
}

/** Topics that contain a given point, filtered for display. */
export function topicsForPoint(topics: Topic[], pointTopics: string[]): Topic[] {
  const byId = new Map(topics.map((topic) => [topic.id, topic]))
  return pointTopics.flatMap((id) => {
    const topic = byId.get(id)
    return topic ? [topic] : []
  })
}


/** Stable identity of a heading: page + heading text. */
export function topicKey(pageRel: string, title: string): string {
  return `${pageRel}#${title.trim().toLowerCase()}`
}

export interface TopicDiff {
  /** Topics the store has never seen. */
  added: Topic[]
  /** Already imported, but the heading moved to a different level or parent. */
  changed: { topic: Topic; previous: StoredTopic }[]
  /** Unchanged and already imported — nothing to show. */
  unchanged: number
}

/**
 * Compare what the notes currently say with what the plugin imported.
 *
 * A topic is identified by page + heading text, so moving a heading is reported
 * as `changed` instead of `added` — the id (and therefore the points pointing at
 * it) can then be migrated rather than forked.
 */
export function diffTopics(current: Topic[], stored: StoredTopic[]): TopicDiff {
  const byKey = new Map(stored.map((topic) => [topic.key, topic]))
  const added: Topic[] = []
  const changed: { topic: Topic; previous: StoredTopic }[] = []
  let unchanged = 0

  for (const topic of current) {
    const previous = byKey.get(topic.key)
    if (!previous) {
      added.push(topic)
      continue
    }
    const samePath = previous.id === topic.id && previous.level === topic.level
    if (samePath) {
      unchanged += 1
      continue
    }
    changed.push({ topic, previous })
  }

  return { added, changed, unchanged }
}

/**
 * After accepting a moved topic, re-point every point that referenced its old id.
 * Returns how many points changed, for the confirmation message.
 */
export function retargetPoints(points: Point[], changes: { topic: Topic; previous: StoredTopic }[]): {
  points: Point[]
  touched: number
} {
  const mapping = new Map(changes.map((change) => [change.previous.id, change.topic.id]))
  let touched = 0

  const next = points.map((point) => {
    let changed = false
    const topics = point.topics.map((id) => {
      const target = mapping.get(id)
      if (!target) return id
      changed = true
      return target
    })
    if (!changed) return point
    touched += 1
    return { ...point, topics }
  })

  return { points: next, touched }
}


/**
 * Sort siblings: explicit `order` first, then the path so the result is stable.
 * Only siblings are compared — callers sort each level separately.
 */
export function compareSiblings(a: StoredTopic, b: StoredTopic): number {
  const left = a.order ?? Number.MAX_SAFE_INTEGER
  const right = b.order ?? Number.MAX_SAFE_INTEGER
  if (left !== right) return left - right
  return a.key.localeCompare(b.key)
}
