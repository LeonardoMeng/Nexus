/**
 * Provider-neutral shapes for a multi-turn chat with tool calls.
 *
 * The renderer runs the agent loop and the tools; the main process only turns
 * one request into one model reply (it holds the API key). Keeping these types
 * neutral is what lets the loop ignore which provider is behind it.
 */
export interface ToolSpec {
  name: string
  description: string
  /** JSON Schema of the input object. */
  parameters: Record<string, unknown>
}

export interface ToolCall {
  id: string
  name: string
  input: Record<string, unknown>
}

export type ChatMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; toolCallId: string; name: string; content: string }

export interface ChatRequest {
  system: string
  messages: ChatMessage[]
  tools: ToolSpec[]
  maxTokens?: number
}

export interface ChatReply {
  ok: boolean
  /** The assistant turn (text and/or tool calls); empty when `ok` is false. */
  message: { role: 'assistant'; content: string; toolCalls: ToolCall[] }
  usage?: { inputTokens: number; outputTokens: number }
  error?: string
}

/** Limits the person sets by hand (Chat → Settings). */
export interface AgentBudget {
  /** Tool calls the agent may make while answering one message. */
  maxToolCallsPerTurn: number
  /** Characters sent to the model in one request (system + history). */
  maxContextChars: number
  /** Messages the person may send in one conversation. */
  maxTurnsPerSession: number
}

export const DEFAULT_BUDGET: AgentBudget = {
  maxToolCallsPerTurn: 8,
  maxContextChars: 24000,
  maxTurnsPerSession: 30,
}

/** One entry of a conversation as shown on screen. */
export type ChatEntry =
  | { type: 'user'; text: string }
  | { type: 'assistant'; text: string }
  | {
      type: 'tool'
      call: ToolCall
      ok: boolean
      result: string
      /** A suggestion (a `propose` tool) the person accepted or dismissed. */
      decision?: 'accepted' | 'dismissed'
      /** The agent has been told the decision. */
      told?: boolean
    }
  | { type: 'error'; message: string }
  | { type: 'limit'; message: string }

/**
 * A conversation: its own short-term memory. Bound to one note when started
 * from one; kept on this machine (`~/.nexus/chats/`), never in the workspace.
 */
export interface Conversation {
  id: string
  title: string
  agentId: string
  pageRel: string | null
  /** Workspace root it belongs to; the list only shows the open workspace's. */
  workspace: string
  createdAt: string
  updatedAt: string
  /** What the model sees. */
  history: ChatMessage[]
  /** What the person sees (includes tool rows and notices). */
  entries: ChatEntry[]
}

export type ConversationSummary = Pick<Conversation, 'id' | 'title' | 'agentId' | 'pageRel' | 'updatedAt'>
