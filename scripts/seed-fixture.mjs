/**
 * Seeds `fixtures/notes` — the deterministic workspace used by the visual
 * regression harness. Run with `node scripts/seed-fixture.mjs`.
 */
import { mkdir, writeFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const target = path.join(root, 'fixtures', 'notes')

const ARTICLE = `原文： https://www.geeksforgeeks.org/artificial-intelligence/what-is-artificial-intelligence-ai/

Artificial Intelligence (AI) is a technology that enables machines and computers to perform tasks that typically require human intelligence. It allows systems to learn from data, recognise patterns and make decisions to solve complex problems.

- Simulates human intelligence through learning and reasoning.
- Processes large amounts of data to identify patterns and insights.
- Continuously improves performance using experience and feedback.

## Real-World Example: How AI Makes a Decision

A simple example of AI is a spam email detector. It checks an email, identifies patterns and predicts whether it is spam.

The process works **like this:**

1. **Input**: An email arrives.
2. **Analysis**: AI checks the email's content, sender and links.
3. **Pattern Recognition**: It compares the email with patterns learned from previous emails.
4. **Prediction**: It predicts whether the email is spam or legitimate.
5. **Action**: The email is kept in the inbox or moved to the spam folder.

> Email Received → Analyze Data → Identify Patterns → Make Prediction → Take Action

This shows how AI uses data and learned patterns to make decisions.

## Core Concepts

### 1. Machine Learning (ML)

Machine Learning is a subset of AI that enables systems to learn from data and improve performance without explicit programming.

- Identifies patterns and relationships from data.
- Improves predictions and decisions through experience.

### 2. Generative AI

Generative AI focuses on creating new content such as text, images, audio and videos using large datasets.

- Generates original content instead of only analyzing data.
`

// Sidebar order mirrors the reference screenshot. The duplicate "Redis" entry
// in the reference cannot exist as two files, so the second one differs.
const PAGES = [
  ['Data Science', 1, ''],
  ['LangChain', 2, ''],
  ['Interview Questions', 4, '📖'],
  ['Redis', 5, ''],
  ['Database', 6, ''],
  ['Data Structure and Algorithm', 7, ''],
  ['Behaviour Questions', 8, ''],
  ['CS Knowledge', 9, '💻'],
  ['Command Line', 10, ''],
  ['Git', 11, ''],
  ['Frontend', 12, ''],
  ['Backend', 13, ''],
  ['Redis Cache', 14, ''],
  ['PTE', 15, '📝'],
  ['AWS', 16, ''],
  ['AWS Cloud Practitioner', 17, ''],
  ['Everyday Life', 18, ''],
  ['菜谱', 19, ''],
  ['旅行清单', 20, ''],
]

// No leading H1: the page title is rendered from frontmatter, exactly like Notion.
const STUB = () => `这个页面是视觉回归用的占位内容。
`

const frontmatter = (data) =>
  `---\n${Object.entries(data)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n')}\n---\n\n`

await rm(target, { recursive: true, force: true })
await mkdir(path.join(target, 'Artificial Intelligence'), { recursive: true })

await writeFile(
  path.join(target, 'Artificial Intelligence', '_index.md'),
  frontmatter({ title: 'Artificial Intelligence', icon: '🧠', order: 3 }) + '',
  'utf8',
)

await writeFile(
  path.join(target, 'Artificial Intelligence', 'What is Artificial Intelligence (AI).md'),
  frontmatter({
    title: 'What is Artificial Intelligence (AI)',
    icon: '🧠',
    order: 1,
    created: '2026-11-30T02:00:00+11:00',
    updated: '2026-11-30T02:00:00+11:00',
  }) + ARTICLE,
  'utf8',
)

for (const [title, order, icon] of PAGES) {
  await writeFile(
    path.join(target, `${title}.md`),
    frontmatter({ title, icon, order }) + STUB(),
    'utf8',
  )
}

console.log(`seeded ${PAGES.length + 2} pages into fixtures/notes`)
