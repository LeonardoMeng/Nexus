import type { HeadingItem } from '@nl/core'

/**
 * Topics come from the notes, never from the plugin.
 *
 * A topic is a heading (H1–H3) in the workspace: people organise the notes,
 * the plugin only reads the structure. Topic ids are derived from the heading
 * path so they survive edits elsewhere in the file.
 */
export interface Topic {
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
