/**
 * Token discipline guard.
 *
 * The whole point of the theme system is that no component hardcodes a color
 * or a typographic size. This script fails the build if one does.
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const scanRoot = path.join(root, 'apps/desktop/src/renderer')

const RULES = [
  {
    name: 'hardcoded color',
    // #fff, #ffffff, rgb(...), rgba(...), hsl(...)
    pattern: /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g,
    hint: 'use a var(--nb-color-*) token (add it to packages/theme/src/css.ts if missing)',
  },
  {
    name: 'hardcoded font size',
    pattern: /font-size:\s*\d+(\.\d+)?px/g,
    hint: 'use var(--nb-font-size) / var(--nb-font-ui) / var(--nb-font-small)',
  },
  {
    name: 'hardcoded content width',
    pattern: /(sidebar|content)-(width|h)\s*:\s*\d+px/g,
    hint: 'use var(--nb-sidebar-width) / var(--nb-content-width)',
  },
]

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      yield* walk(full)
    } else if (/\.(css|tsx?|jsx?)$/.test(entry.name)) {
      yield full
    }
  }
}

const violations = []

try {
  await stat(scanRoot)
} catch {
  console.log('no renderer sources to scan')
  process.exit(0)
}

for await (const file of walk(scanRoot)) {
  const text = await readFile(file, 'utf8')
  const lines = text.split('\n')
  for (const rule of RULES) {
    lines.forEach((line, index) => {
      rule.pattern.lastIndex = 0
      if (rule.pattern.test(line)) {
        violations.push({
          file: path.relative(root, file),
          line: index + 1,
          rule: rule.name,
          text: line.trim(),
          hint: rule.hint,
        })
      }
    })
  }
}

if (violations.length === 0) {
  console.log('token check: clean')
  process.exit(0)
}

console.error(`token check: ${violations.length} violation(s)\n`)
for (const v of violations) {
  console.error(`  ${v.file}:${v.line}  [${v.rule}]`)
  console.error(`    ${v.text}`)
  console.error(`    → ${v.hint}\n`)
}
process.exit(1)
