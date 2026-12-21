import type { PluginHostApi } from '../plugins/types'
import type { AgentTool } from './types.ts'
import { addToNote } from './notes.ts'

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/**
 * Suggestions for the notes. The agent never writes a note: it suggests an
 * addition, the person sees it in Chat and decides.
 */
export function noteTools(workspace: PluginHostApi['workspace']): AgentTool[] {
  const check = async (input: Record<string, unknown>) => {
    const relPath = str(input.relPath)
    const markdown = str(input.markdown)
    if (!relPath) throw new Error('"relPath" is required')
    if (!markdown) throw new Error('"markdown" is required')
    const page = await workspace.read(relPath)
    const afterHeading = str(input.afterHeading) || undefined
    return { relPath, markdown, afterHeading, reason: str(input.reason) || undefined, title: page.title }
  }

  return [
    {
      name: 'suggest_note_addition',
      kind: 'propose',
      description:
        'Suggest adding a passage to one of the learner\'s notes (an explanation that finally worked, a ' +
        'missing step, a worked example, a correction). The learner sees it and decides; nothing is ' +
        'written unless they accept. Suggest only what the note lacks, written in the note\'s own ' +
        'language and style, and say why. Use it sparingly: at most one suggestion per answer.',
      parameters: {
        type: 'object',
        properties: {
          relPath: { type: 'string', description: 'The note, e.g. "AI/Attention.md"' },
          markdown: { type: 'string', description: 'The passage to add (Markdown)' },
          afterHeading: {
            type: 'string',
            description: 'Add it at the end of the section under this heading (optional; default: end of the note)',
          },
          reason: { type: 'string', description: 'One sentence the learner reads: why add this' },
        },
        required: ['relPath', 'markdown', 'reason'],
      },
      run: async (input) => {
        const { title } = await check(input)
        return `Shown to the learner as a suggestion for "${title}". It is added only if they accept; do not say it was added.`
      },
      proposal: {
        view: async (input) => {
          const { title, afterHeading, markdown, reason } = await check(input)
          return {
            title: afterHeading ? `${title} › ${afterHeading}` : title,
            target: title,
            markdown,
            reason,
          }
        },
        accept: async (input) => {
          const { relPath, markdown, afterHeading } = await check(input)
          await addToNote(relPath, markdown, afterHeading)
        },
      },
    },
  ]
}
