import type {
  AgentBudget,
  ChatMessage,
  ChatReply,
  ChatRequest,
  ToolCall,
  ToolSpec,
} from '../../../shared/agent.ts'

export type { AgentBudget, ChatMessage, ChatReply, ChatRequest, ToolCall, ToolSpec }
export { DEFAULT_BUDGET } from '../../../shared/agent.ts'

/**
 * A tool the agent may call.
 *
 * `read` tools only look; `propose` tools may only produce a proposal for the
 * person to accept (A2) — no tool writes data directly.
 */
export interface AgentTool extends ToolSpec {
  kind: 'read' | 'propose'
  run(input: Record<string, unknown>): Promise<unknown>
  /**
   * `propose` tools: how the suggestion is shown in Chat, and what accepting
   * it does. `run` only checks the input; nothing changes until the person
   * presses Accept.
   */
  proposal?: {
    view(input: Record<string, unknown>): Promise<ProposalView>
    accept(input: Record<string, unknown>): Promise<void>
  }
}

/** A suggestion card. */
export interface ProposalView {
  /** One line: what would change. */
  title: string
  /** Where (a note, a knowledge point). */
  target?: string
  /** Why the agent suggests it. */
  reason?: string
  /** Content to preview (Markdown). */
  markdown?: string
}

/** What happened while answering one message, in order (for the UI and logs). */
export type AgentEvent =
  | { type: 'assistant'; text: string }
  | { type: 'tool'; call: ToolCall; ok: boolean; result: string }
  | { type: 'error'; message: string }
  | { type: 'limit'; message: string }

export type ChatFn = (request: ChatRequest) => Promise<ChatReply>
