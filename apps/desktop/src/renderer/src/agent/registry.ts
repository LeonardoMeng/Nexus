import type { MessageKey } from '../../../shared/i18n'
import { PLUGINS } from '../plugins/registry'
import { createPluginApi } from '../plugins/api'
import type { AgentTool } from './types.ts'
import { workspaceTools } from './workspaceTools.ts'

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

/** What a plugin hands the harness. */
export interface HarnessContribution {
  agents?: Omit<AgentProfile, 'pluginId'>[]
  tools?: AgentTool[]
}

export interface Harness {
  agents: AgentProfile[]
  tools: AgentTool[]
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
  const tools: AgentTool[] = [...workspaceTools(hostApi.workspace)]
  for (const plugin of PLUGINS) {
    if (!plugin.harness) continue
    const contribution = plugin.harness(createPluginApi(plugin.id))
    for (const agent of contribution.agents ?? []) agents.push({ ...agent, pluginId: plugin.id })
    tools.push(...(contribution.tools ?? []))
  }
  cached = { agents, tools }
  return cached
}
