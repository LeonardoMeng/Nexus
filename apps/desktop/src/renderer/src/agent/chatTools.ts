import type { Conversation, ConversationSummary } from '../../../shared/agent.ts'
import type { AgentTool } from './types.ts'

export interface ChatSource {
  /** Conversations of the open workspace, newest first. */
  list(): Promise<ConversationSummary[]>
  read(id: string): Promise<Conversation | null>
}

/** How many past conversations a search looks through. */
const MAX_SCANNED = 60

/**
 * The host's tool over past conversations (layer 1 of memory): find where
 * something was said before. Read-only; conversations stay on this machine.
 */
export function chatTools(source: ChatSource): AgentTool[] {
  return [
    {
      name: 'search_chats',
      kind: 'read',
      description:
        'Search earlier conversations in this workspace for words, to check what the learner ' +
        'actually said before. Returns matching messages with the conversation title and date.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string', description: 'Words that must all appear' } },
        required: ['query'],
      },
      run: async (input) => {
        const words = String(input.query ?? '')
          .toLowerCase()
          .split(/\s+/)
          .filter(Boolean)
        if (words.length === 0) return []
        const summaries = [...(await source.list())].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        const hits: { chatId: string; title: string; date: string; role: string; text: string }[] = []
        for (const summary of summaries.slice(0, MAX_SCANNED)) {
          const chat = await source.read(summary.id)
          if (!chat) continue
          for (const entry of chat.entries) {
            if (entry.type !== 'user' && entry.type !== 'assistant') continue
            const text = entry.text.toLowerCase()
            if (!words.every((word) => text.includes(word))) continue
            hits.push({
              chatId: chat.id,
              title: chat.title,
              date: chat.updatedAt.slice(0, 10),
              role: entry.type === 'user' ? 'learner' : 'tutor',
              text: snippet(entry.text, words[0]),
            })
            if (hits.length >= 20) return hits
          }
        }
        return hits
      },
    },
  ]
}

function snippet(text: string, word: string, radius = 160): string {
  const at = text.toLowerCase().indexOf(word)
  const start = Math.max(0, at - radius)
  const end = Math.min(text.length, at + word.length + radius)
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`
}
