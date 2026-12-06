import type { StoredTopic } from './types.ts'

/** Topic id from its heading path: lower case, punctuation to dashes, CJK kept. */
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
 * Sort siblings: explicit `order` first, then the path so the result is stable.
 * Only siblings are compared — callers sort each level separately.
 */
export function compareSiblings(a: StoredTopic, b: StoredTopic): number {
  const left = a.order ?? Number.MAX_SAFE_INTEGER
  const right = b.order ?? Number.MAX_SAFE_INTEGER
  if (left !== right) return left - right
  return a.key.localeCompare(b.key)
}
