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

export function convertPastedMath(slice: Slice, schema: Schema): Slice {
  if (!schema.nodes.mathBlock || !schema.nodes.inlineMath) return slice

  const nodes: PMNode[] = []
  let changed = false
  let sawBlock = false

  slice.content.forEach((node) => {
    if (node.type.name === 'paragraph' && node.childCount === 1 && node.firstChild?.isText) {
      const text = node.firstChild.text ?? ''

      const block = BLOCK_ONLY.exec(text)
      if (block) {
        nodes.push(schema.nodes.mathBlock.create({ latex: normalizeLatex(block[1].trim()) }))
        changed = true
        sawBlock = true
        return
      }

      const parts = inlineParts(text, schema)
      if (parts) {
        nodes.push(node.type.create(node.attrs, parts, node.marks))
        changed = true
        return
      }
    }
    nodes.push(node)
  })

  if (!changed) return slice
  // Replacing a paragraph with a block node invalidates the original open
  // depths; ProseMirror would silently drop such a slice.
  return new SliceCtor(
    Fragment.fromArray(nodes),
    sawBlock ? 0 : slice.openStart,
    sawBlock ? 0 : slice.openEnd,
  )
}
