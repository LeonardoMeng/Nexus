#!/usr/bin/env node
/**
 * Repair double-escaped LaTeX in a notes workspace.
 *
 * Content copied out of JSON, chat transcripts or code blocks often arrives as
 * `\\text{…}` instead of `\text{…}`. KaTeX reads `\\` as a line break, so the
 * command silently turns into letters ("\\times" renders as "times").
 *
 * Usage:
 *   node scripts/fix-math-escapes.mjs <workspace>          # dry run
 *   node scripts/fix-math-escapes.mjs <workspace> --write  # apply
 */
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const root = process.argv[2]
const apply = process.argv.includes('--write')
if (!root) {
  console.error('usage: node scripts/fix-math-escapes.mjs <workspace> [--write]')
  process.exit(1)
}

/** `\\x` (a line break masquerading as a command) → `\x`; real breaks keep. */
const unescape = (latex) => latex.replace(/\\\\(?=[A-Za-z])/g, '\\')

const fixMath = (text) =>
  text
    .replace(/\$\$([\s\S]+?)\$\$/g, (whole, inner) => {
      const fixed = unescape(inner)
      return fixed === inner ? whole : `$$${fixed}$$`
    })
    .replace(/(?<!\\\$)\$([^$\n]+?)\$/g, (whole, inner) => {
      const fixed = unescape(inner)
      return fixed === inner ? whole : `$${fixed}$`
    })

async function walk(dir, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const abs = join(dir, entry.name)
    if (entry.isDirectory()) await walk(abs, out)
    else if (entry.name.endsWith('.md')) out.push(abs)
  }
  return out
}

const files = await walk(root)
let touched = 0
let formulas = 0

for (const file of files) {
  const text = await readFile(file, 'utf8')
  const fixed = fixMath(text)
  if (fixed === text) continue

  const before = (text.match(/\\\\[A-Za-z]/g) ?? []).length
  touched += 1
  formulas += before
  console.log(`${apply ? 'fix' : 'would fix'} ${file.replace(root, '')}  (${before} escapes)`)
  if (apply) await writeFile(file, fixed, 'utf8')
}

console.log(`\n${files.length} files scanned · ${touched} would change · ${formulas} escapes`)
if (!apply && touched > 0) console.log('re-run with --write to apply')
