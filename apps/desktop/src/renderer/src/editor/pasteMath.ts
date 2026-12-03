import type { Node as PMNode, Schema, Slice } from '@tiptap/pm/model'
import { Fragment, Slice as SliceCtor } from '@tiptap/pm/model'

/**
 * Pasting a formula.
 *
 * Pasting plain text never goes through the markdown parser, so `$$…$$` would
 * land as literal text. This converts, for every pasted paragraph:
 *
 *   - a paragraph that is *only* `$$…$$` → a block formula node
 *   - `$…$` runs inside a paragraph → inline formula nodes
 *
 * The inline rule is the full Pandoc one (a following digit disqualifies the
 * closing `$`), which is possible here because the whole text is known up
 * front — unlike the live input rule, which has to look at the cursor.
 */

const BLOCK_ONLY = /^\s*\$\$([\s\S]+?)\$\$\s*$/

/**
 * Content copied out of JSON or a chat transcript often arrives double
 * escaped (`\\text{…}`). KaTeX reads `\\` as a line break, so the command
 * silently degrades into letters. Real line breaks are followed by whitespace
 * or `&`, never by a letter — so this is safe.
 */
const normalizeLatex = (latex: string): string => latex.replace(/\\\\(?=[A-Za-z])/g, '\\')
const INLINE = /(?<=^|[\s(])\$([^\s$][^$\n]*?[^\s$]|[^\s$])\$(?![\d])/g

function inlineParts(text: string, schema: Schema): PMNode[] | null {
  const parts: PMNode[] = []
  let last = 0
  let matched = false

  for (const match of text.matchAll(INLINE)) {
    const start = match.index ?? 0
    if (start > last) parts.push(schema.text(text.slice(last, start)))
    parts.push(schema.nodes.inlineMath.create({ latex: normalizeLatex(match[1]) }))
    last = start + match[0].length
    matched = true
  }

  if (!matched) return null
  if (last < text.length) parts.push(schema.text(text.slice(last)))
  return parts
}

/**
 * Convert formulas anywhere in the pasted slice.
 *
 * Rich-text pastes arrive as paragraphs with formatted runs, and lists wrap
 * their paragraphs one level down — an earlier version only looked at plain
 * single-text-node paragraphs, so those formulas stayed literal text and the
 * serialiser escaped their backslashes on the way to disk.
 */
export function convertPastedMath(slice: Slice, schema: Schema): Slice {
  if (!schema.nodes.mathBlock || !schema.nodes.inlineMath) return slice

  let changed = false
  let sawBlock = false

  const convert = (node: PMNode): PMNode => {
    // A paragraph that is only `$$…$$` becomes a block formula.
    if (node.type.name === 'paragraph' && node.childCount === 1 && node.firstChild?.isText) {
      const block = BLOCK_ONLY.exec(node.firstChild.text ?? '')
      if (block) {
        changed = true
        sawBlock = true
        return schema.nodes.mathBlock.create({ latex: normalizeLatex(block[1].trim()) })
      }
    }

    // Rich text can split the same formula across several nodes (a bold run,
    // a link); look at the paragraph's whole text before going per-run.
    if (node.isTextblock && node.textContent.trim().startsWith('$$')) {
      const whole = BLOCK_ONLY.exec(node.textContent)
      if (whole) {
        changed = true
        sawBlock = true
        return schema.nodes.mathBlock.create({ latex: normalizeLatex(whole[1].trim()) })
      }
    }

    if (node.isTextblock) {
      const parts: PMNode[] = []
      let touched = false
      node.forEach((child) => {
        if (child.isText) {
          const converted = inlineParts(child.text ?? '', schema)
          if (converted) {
            // Keep the run's formatting on the text pieces.
            for (const part of converted) {
              parts.push(part.isText && child.marks.length ? schema.text(part.text ?? '', child.marks) : part)
            }
            touched = true
            return
          }
        }
        parts.push(child)
      })
      if (!touched) return node
      changed = true
      return node.type.create(node.attrs, parts, node.marks)
    }

    if (node.isBlock && node.childCount > 0) {
      const children: PMNode[] = []
      let touched = false
      node.forEach((child) => {
        const next = convert(child)
        if (next !== child) touched = true
        children.push(next)
      })
      if (!touched) return node
      changed = true
      return node.type.create(node.attrs, children, node.marks)
    }

    return node
  }

  const nodes: PMNode[] = []
  slice.content.forEach((node) => nodes.push(convert(node)))

  if (!changed) return slice
  // Swapping a paragraph for a block node invalidates the open depths.
  return new SliceCtor(
    Fragment.fromArray(nodes),
    sawBlock ? 0 : slice.openStart,
    sawBlock ? 0 : slice.openEnd,
  )
}
