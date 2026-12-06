import { useApp } from '../store'
import { insertSection } from './noteEdit.ts'

/**
 * Writing into notes from Chat. Only the person triggers these (a button, or
 * accepting a suggestion); no tool calls them directly.
 */

/** Add `section` to a note, under `afterHeading` when given; the open editor reloads. */
export async function addToNote(relPath: string, section: string, afterHeading?: string): Promise<void> {
  const app = useApp.getState()
  // Unsaved keystrokes go to disk first, so the addition lands on top of them.
  await app.flushSave()
  const page = await window.api.pages.read(relPath)
  await window.api.pages.save(relPath, {
    frontmatter: page.frontmatter,
    markdown: insertSection(page.markdown, section, afterHeading),
  })
  await app.handleExternal([relPath])
}

/** A new top-level note holding `markdown`; returns its path. */
export async function saveAsNote(title: string, markdown: string): Promise<string> {
  const node = await window.api.pages.create(null, title.trim() || 'Untitled')
  const page = await window.api.pages.read(node.relPath)
  await window.api.pages.save(node.relPath, { frontmatter: page.frontmatter, markdown: `${markdown.trim()}\n` })
  await useApp.getState().refresh()
  return node.relPath
}

/** Leave Chat and show a note. */
export function showNote(relPath: string): void {
  const app = useApp.getState()
  app.setNavSection('home')
  void app.openPage(relPath)
}
