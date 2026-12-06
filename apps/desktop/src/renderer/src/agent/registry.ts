import type { MessageKey } from '../../../shared/i18n'
import { PLUGINS } from '../plugins/registry'
import { createPluginApi } from '../plugins/api'
import type { AgentTool } from './types.ts'
import { workspaceTools } from './workspaceTools.ts'
import { chatTools } from './chatTools.ts'

/**
 * An agent a plugin offers in Chat: a name and a skill (its role and method).
 * Tools are pooled: every agent sees the host's tools and every plugin's.
 */
export interface AgentProfile {
  id: string
  pluginId: string
  titleKey: MessageKey
  /** The agent's instructions — the "skill". */
  skill: string
}

/** What the harness knows when it builds a prompt for one message. */
export interface AgentContextInput {
  agentId: string
  /** The page the conversation is about, if any. */
  pageRel: string | null
  /** The message being answered. */
  userText: string
  /** Most characters the contribution may use. */
  maxChars: number
}

/**
 * A plugin's part of the system prompt for its own agents, e.g. what the tutor
 * remembers about the learner. Returns '' when it has nothing to add.
 */
export type ContextProvider = (input: AgentContextInput) => Promise<string>

/** What a plugin hands the harness. */
export interface HarnessContribution {
  agents?: Omit<AgentProfile, 'pluginId'>[]
  tools?: AgentTool[]
  context?: ContextProvider
}

export interface Harness {
  agents: AgentProfile[]
  tools: AgentTool[]
  /** Context providers by plugin id; only used for that plugin's agents. */
  contexts: Map<string, ContextProvider>
}

let cached: Harness | null = null

/**
 * Everything the harness can use: the host's own read-only tools over the
 * notes plus whatever each installed plugin contributes. Built once; plugins
 * are compiled in, so the set does not change while the app runs.
 */
export function harness(): Harness {
  if (cached) return cached
  const hostApi = createPluginApi('nexus')
  const agents: AgentProfile[] = []
  const tools: AgentTool[] = [
    ...workspaceTools(hostApi.workspace),
    ...chatTools({ list: () => window.api.chats.list(), read: (id) => window.api.chats.read(id) }),
  ]
  const contexts = new Map<string, ContextProvider>()
  for (const plugin of PLUGINS) {
    if (!plugin.harness) continue
    const contribution = plugin.harness(createPluginApi(plugin.id))
    for (const agent of contribution.agents ?? []) agents.push({ ...agent, pluginId: plugin.id })
    tools.push(...(contribution.tools ?? []))
    if (contribution.context) contexts.set(plugin.id, contribution.context)
  }
  cached = { agents, tools, contexts }
  return cached
}
