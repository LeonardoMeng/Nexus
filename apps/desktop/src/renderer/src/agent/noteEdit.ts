/**
 * Where an addition goes in a note. Pure, so it can be tested without the app.
 */

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/

/** Normalise heading text for matching ("## 2. Self-Attention " ≈ "self-attention"). */
const key = (text: string): string =>
  text
    .replace(/^📄\s*/, '')
    .replace(/^[\d.]+\s+/, '')
    .trim()
    .toLowerCase()

/**
 * Insert `section` into `markdown`: at the end of the section under
 * `afterHeading` (before the next heading of the same or a higher level), or
 * at the end of the note when the heading is missing or not given. Fenced code
 * is skipped so a `#` comment is never taken for a heading.
 */
export function insertSection(markdown: string, section: string, afterHeading?: string): string {
  const body = section.trim()
  if (!body) return markdown
  const lines = markdown.split('\n')

  let insertAt = -1
  if (afterHeading?.trim()) {
    const wanted = key(afterHeading.replace(/^#+\s*/, ''))
    let inFence = false
    let level = 0
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index]
      if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
      if (inFence) continue
      const match = HEADING.exec(line)
      if (!match) continue
      if (level > 0 && match[1].length <= level) {
        insertAt = index
        break
      }
      if (level === 0 && key(match[2]) === wanted) level = match[1].length
    }
    if (level > 0 && insertAt < 0) insertAt = lines.length
  }

  if (insertAt < 0) {
    const trimmed = markdown.replace(/\s+$/, '')
    return trimmed ? `${trimmed}\n\n${body}\n` : `${body}\n`
  }

  const before = lines.slice(0, insertAt).join('\n').replace(/\s+$/, '')
  const after = lines.slice(insertAt).join('\n')
  return after ? `${before}\n\n${body}\n\n${after}` : `${before}\n\n${body}\n`
}
