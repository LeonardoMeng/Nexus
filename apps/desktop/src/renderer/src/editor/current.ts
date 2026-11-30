import type { Editor } from '@tiptap/react'
import { findStylePreset, type StylePreset } from '../../../shared/styles'

/** The editor of the page that is currently open (null when none is mounted). */
let current: Editor | null = null

export function setCurrentEditor(editor: Editor | null): void {
  current = editor
}

export function getCurrentEditor(): Editor | null {
  return current
}

/**
 * Apply (or toggle off) a preset on the current selection.
 * Returns false when there is no editor or the selection is empty.
 */
export function applyStylePreset(id: string): boolean {
  const preset = findStylePreset(id)
  const editor = current
  if (!preset || !editor) return false

  const { from, to, empty } = editor.state.selection
  if (empty) return false

  void from
  void to

  const active = editor.isActive('styling', {
    color: preset.color,
    background: preset.background,
  })

  if (active) {
    editor.chain().focus().unsetStyling().run()
    if (preset.bold) editor.chain().focus().unsetBold().run()
    return true
  }

  editor
    .chain()
    .focus()
    .setStyling({ color: preset.color, background: preset.background })
    .run()
  if (preset.bold) editor.chain().focus().setBold().run()
  return true
}

export function describePreset(preset: StylePreset): string {
  return preset.id
}
