/**
 * Local edits to a note that leave every other byte as it was.
 *
 * The learner's notes have their own style (heading levels, emoji headings,
 * link forms, callouts, spacing). Rewriting a whole note through a markdown
 * parser would normalise all of that, so edits here work on the raw text:
 * each one names an exact, unique place, inserts or replaces text there
 * verbatim, and touches nothing else. Frontmatter is never changed.
 */
import { createHash } from 'node:crypto'

export type NoteEdit =
  /** Replace one exact, unique passage. */
  | { op: 'replace'; find: string; text: string }
  /** New lines right after the line where the unique anchor ends. */
  | { op: 'insert_after'; anchor: string; text: string }
  /** New lines right before the line where the unique anchor starts. */
  | { op: 'insert_before'; anchor: string; text: string }
  /** New lines after the last non-blank line of a section (up to the next heading of the same or a higher level). */
  | { op: 'append_to_section'; heading: string; text: string }

export interface EditPreview {
  op: NoteEdit['op']
  /** Line number (1-based, in the body) where the change starts. */
  line: number
  removed: string[]
  added: string[]
  /** Unchanged lines around it, to show where it lands. */
  before: string[]
  after: string[]
}

export function hashText(text: string): string {
  return createHash('sha1').update(text).digest('hex')
}

/** Frontmatter block (kept verbatim) and the body after it. */
export function splitRaw(raw: string): { head: string; body: string } {
  const match = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw)
  return match ? { head: match[0], body: raw.slice(match[0].length) } : { head: '', body: raw }
}

function uniqueIndex(body: string, needle: string, what: string): number {
  if (!needle) throw new Error(`${what} is empty`)
  const first = body.indexOf(needle)
  if (first < 0) throw new Error(`${what} not found in the note: ${JSON.stringify(needle.slice(0, 80))}`)
  if (body.indexOf(needle, first + 1) >= 0) {
    throw new Error(`${what} occurs more than once; include more surrounding text: ${JSON.stringify(needle.slice(0, 80))}`)
  }
  return first
}

/** The text as whole lines: no trailing line break (one is added on insert). */
function asLines(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\n+$/, '')
}

function lineEnd(body: string, index: number): number {
  const end = body.indexOf('\n', index)
  return end < 0 ? body.length : end
}

function lineStart(body: string, index: number): number {
  return body.lastIndexOf('\n', index - 1) + 1
}

/** Heading text without markup: `## 📄 [Attention](<a.md>)` → `📄 attention`. */
function headingKey(text: string): string {
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~=]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

interface Heading {
  level: number
  key: string
  start: number
  end: number
}

function headingsOf(body: string): Heading[] {
  const out: Heading[] = []
  let fence: string | null = null
  let offset = 0
  for (const line of body.split('\n')) {
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line)
    if (fenceMatch) {
      const mark = fenceMatch[1] ?? ''
      if (!fence) fence = mark[0] ?? null
      else if (mark[0] === fence) fence = null
    } else if (!fence) {
      const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
      if (h) out.push({ level: (h[1] ?? '').length, key: headingKey(h[2] ?? ''), start: offset, end: offset + line.length })
    }
    offset += line.length + 1
  }
  return out
}

function findSection(body: string, heading: string): { insertAt: number } {
  const wanted = headingKey(heading.replace(/^#+\s*/, ''))
  if (!wanted) throw new Error('heading is empty')
  const all = headingsOf(body)
  let matches = all.filter((h) => h.key === wanted)
  if (matches.length === 0) matches = all.filter((h) => h.key.includes(wanted))
  if (matches.length === 0) throw new Error(`no heading "${heading}" in the note`)
  if (matches.length > 1) throw new Error(`heading "${heading}" matches ${matches.length} headings; be more specific`)
  const target = matches[0] as Heading
  const next = all.find((h) => h.start > target.start && h.level <= target.level)
  const sectionEnd = next ? next.start : body.length
  // After the last non-blank line of the section (or the heading itself).
  const section = body.slice(target.start, sectionEnd)
  const trimmed = section.replace(/\s+$/, '')
  return { insertAt: target.start + trimmed.length }
}

function preview(op: NoteEdit['op'], oldBody: string, newBody: string): EditPreview {
  const a = oldBody.split('\n')
  const b = newBody.split('\n')
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  return {
    op,
    line: head + 1,
    removed: a.slice(head, a.length - tail),
    added: b.slice(head, b.length - tail),
    before: a.slice(Math.max(0, head - 2), head),
    after: a.slice(a.length - tail, a.length - tail + 2),
  }
}

function applyOne(body: string, edit: NoteEdit): string {
  switch (edit.op) {
    case 'replace': {
      const at = uniqueIndex(body, edit.find, 'find')
      return body.slice(0, at) + edit.text + body.slice(at + edit.find.length)
    }
    case 'insert_after': {
      const at = uniqueIndex(body, edit.anchor, 'anchor')
      const end = lineEnd(body, at + edit.anchor.length)
      return `${body.slice(0, end)}\n${asLines(edit.text)}${body.slice(end)}`
    }
    case 'insert_before': {
      const at = uniqueIndex(body, edit.anchor, 'anchor')
      const start = lineStart(body, at)
      return `${body.slice(0, start)}${asLines(edit.text)}\n${body.slice(start)}`
    }
    case 'append_to_section': {
      const { insertAt } = findSection(body, edit.heading)
      return `${body.slice(0, insertAt)}\n${asLines(edit.text)}${body.slice(insertAt)}`
    }
  }
}

/** Apply edits in order; throws, changing nothing, if any one cannot be placed. */
export function applyNoteEdits(raw: string, edits: NoteEdit[]): { text: string; previews: EditPreview[] } {
  if (edits.length === 0) throw new Error('no edits')
  const { head, body } = splitRaw(raw)
  let current = body
  const previews: EditPreview[] = []
  for (const edit of edits) {
    if (edit.op !== 'replace' && !asLines(edit.text).trim()) throw new Error(`${edit.op}: text is empty`)
    const next = applyOne(current, edit)
    previews.push(preview(edit.op, current, next))
    current = next
  }
  return { text: head + current, previews }
}
