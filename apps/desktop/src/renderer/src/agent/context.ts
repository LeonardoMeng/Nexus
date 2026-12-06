import type { AgentBudget, ChatMessage } from './types.ts'

const size = (message: ChatMessage): number =>
  message.content.length +
  (message.role === 'assistant' ? JSON.stringify(message.toolCalls ?? []).length : 0)

/**
 * The newest part of a conversation that fits in `maxChars`.
 *
 * Oldest messages go first, and the result always starts at a user message,
 * so a tool result is never sent without the call that asked for it. The last
 * user message is always kept, even if it alone is over the limit.
 */
export function fitHistory(messages: ChatMessage[], maxChars: number): ChatMessage[] {
  const lastUser = messages.map((message) => message.role).lastIndexOf('user')
  let start = 0
  let total = messages.reduce((sum, message) => sum + size(message), 0)
  while (total > maxChars && start < lastUser) {
    total -= size(messages[start])
    start += 1
  }
  while (start < lastUser && messages[start].role !== 'user') start += 1
  return messages.slice(start)
}

export function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, Math.max(0, maxChars))}\n…[truncated ${text.length - maxChars} characters]`
}

export interface ContextParts {
  /** The agent's role and method (a skill). */
  skill: string
  /** What the agent's plugin adds (e.g. memory about the learner), already within its share. */
  extra?: string
  /** The page being discussed, if any. */
  page?: { relPath: string; title: string; markdown: string } | null
  /** Language the agent must reply in. */
  language: 'en' | 'zh'
  budget: AgentBudget
}

/** Share of the context budget a plugin's own context (memory) may take. */
export const EXTRA_SHARE = 0.1

/**
 * The system prompt: skill, then what the agent's plugin adds (memory), then
 * the page, then the rules every agent follows. The plugin part gets at most a
 * tenth of the context budget and the page at most half; the agent can read
 * more of either with tools.
 */
export function buildSystem({ skill, extra, page, language, budget }: ContextParts): string {
  const parts = [skill.trim()]
  if (extra?.trim()) parts.push(truncate(extra.trim(), Math.floor(budget.maxContextChars * EXTRA_SHARE)))
  if (page) {
    parts.push(
      [
        `## Current page`,
        `Title: ${page.title}`,
        `Path: ${page.relPath}`,
        '',
        truncate(page.markdown, Math.floor(budget.maxContextChars / 2)),
      ].join('\n'),
    )
  }
  parts.push(
    [
      '## Rules',
      `- Reply in ${language === 'zh' ? 'Chinese (简体中文)' : 'English'}.`,
      '- The notes are the source of truth. Never claim to have changed them; you cannot.',
      `- You may call at most ${budget.maxToolCallsPerTurn} tools before answering.`,
    ].join('\n'),
  )
  return parts.join('\n\n')
}
