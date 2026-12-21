import { create } from 'zustand'
import type { Conversation, ConversationSummary } from '../../../shared/agent.ts'
import { DEFAULT_BUDGET, type AgentBudget } from './types.ts'

/**
 * Chat, owned by the host. Each conversation is its own short-term memory,
 * usually about one note; conversations are saved on this machine.
 */
/** Harness pages shown in the Chat area besides conversations. */
export type ChatView = 'chat' | 'settings' | 'memory' | 'points' | 'topics'

interface ChatState {
  /** What the Chat main area shows. */
  view: ChatView
  /** The conversation on screen (may be new and not saved yet). */
  current: Conversation | null
  /** Saved conversations of the open workspace, newest first. */
  list: ConversationSummary[]
  budget: AgentBudget
  /** Reload the list and the harness settings. */
  refresh: () => Promise<void>
  /** Start an empty conversation about `pageRel` (not saved until the first message). */
  newChat: (pageRel: string | null, title: string, agentId: string) => void
  open: (id: string) => Promise<void>
  /** Store a conversation (shown if it is the current one); saved once it has messages. */
  update: (chat: Conversation) => Promise<void>
  remove: (id: string) => Promise<void>
  showSettings: () => void
  /** Show what agents remember. */
  showMemory: () => void
  /** Show a harness page (knowledge points, topics, …). */
  show: (view: Exclude<ChatView, 'chat'>) => void
}

const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

export const useChat = create<ChatState>((set, get) => ({
  view: 'chat',
  current: null,
  list: [],
  budget: { ...DEFAULT_BUDGET },

  refresh: async () => {
    const [list, config] = await Promise.all([window.api.chats.list(), window.api.llm.config('agent')])
    set({ list, budget: config.budget })
  },

  newChat: (pageRel, title, agentId) => {
    const now = new Date().toISOString()
    set({
      view: 'chat',
      current: {
        id: newId(),
        title,
        agentId,
        pageRel,
        workspace: '',
        createdAt: now,
        updatedAt: now,
        history: [],
        entries: [],
      },
    })
  },

  open: async (id) => {
    const chat = await window.api.chats.read(id)
    if (chat) set({ current: chat, view: 'chat' })
  },

  update: async (chat) => {
    // A reply that lands after the person switched chats is saved, not shown.
    const { current } = get()
    if (!current || current.id === chat.id) set({ current: chat })
    if (chat.entries.length === 0) return
    await window.api.chats.save(chat)
    set({ list: await window.api.chats.list() })
  },

  remove: async (id) => {
    await window.api.chats.remove(id)
    const { current } = get()
    set({ list: await window.api.chats.list(), current: current?.id === id ? null : current })
  },

  showSettings: () => set({ view: 'settings' }),
  showMemory: () => set({ view: 'memory' }),
  show: (view) => set({ view }),
}))
