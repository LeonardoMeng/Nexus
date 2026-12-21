import type { MessageKey } from '../../../shared/i18n'
import { PLUGINS } from '../plugins/registry'
import { createPluginApi } from '../plugins/api'
import type { AgentTool } from './types.ts'
import { workspaceTools } from './workspaceTools.ts'
import { chatTools } from './chatTools.ts'
import { noteTools } from './noteTools.ts'
import { learner } from '../learner/host.ts'
import { learnerTools } from '../learner/tools.ts'
import { proposeTools } from '../learner/proposeTools.ts'
import { memoryTools } from '../learner/memoryTools.ts'
import { TUTOR_ID, TUTOR_SKILL, pointsInPlay } from '../learner/tutor.ts'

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
  /** The harness's own context for every agent: memory about the learner. */
  memory: ContextProvider
}

let cached: Harness | null = null

/**
 * Tools whose data belongs to the open workspace: the specs are fixed, each
 * call builds the tool again so it reaches the current workspace's learner.
 */
function perWorkspace(build: () => AgentTool[]): AgentTool[] {
  return build().map((spec) => ({
    ...spec,
    run: (input) => current(spec.name).run(input),
    ...(spec.proposal
      ? {
          proposal: {
            view: (input: Record<string, unknown>) => current(spec.name).proposal!.view(input),
            accept: (input: Record<string, unknown>) => current(spec.name).proposal!.accept(input),
          },
        }
      : {}),
  }))
  function current(name: string): AgentTool {
    const tool = build().find((entry) => entry.name === name)
    if (!tool) throw new Error(`tool gone: ${name}`)
    return tool
  }
}

/** The harness's own agent, always first: the learning assistant. */
const TUTOR: AgentProfile = { id: TUTOR_ID, pluginId: 'nexus', titleKey: 'chat.tutorAgent', skill: TUTOR_SKILL }

/**
 * What the harness remembers about the learner, for every agent: the
 * overview, the profile and the pages of the points in play.
 */
async function memoryContext({ pageRel, userText, maxChars }: AgentContextInput): Promise<string> {
  const current = learner()
  const onPage = pageRel ? await current.onPage(pageRel) : []
  const ids = pointsInPlay(await current.knowledge.points(), new Set(onPage.map((point) => point.id)), userText)
  return current.memory.context(ids, maxChars)
}

/**
 * Everything the harness can use: its own tutor and tools (notes, past
 * chats, the learner model, memory) plus whatever each installed plugin
 * contributes. Built once; plugins are compiled in, so the set does not
 * change while the app runs.
 */
export function harness(): Harness {
  if (cached) return cached
  const hostApi = createPluginApi('nexus')
  const agents: AgentProfile[] = [TUTOR]
  const tools: AgentTool[] = [
    ...workspaceTools(hostApi.workspace),
    ...noteTools(hostApi.workspace),
    ...chatTools({ list: () => window.api.chats.list(), read: (id) => window.api.chats.read(id) }),
    ...perWorkspace(() => learnerTools(learner().api('tutor'))),
    ...perWorkspace(() => proposeTools(learner().api('tutor'))),
    ...perWorkspace(() => memoryTools(learner().memory)),
  ]
  const contexts = new Map<string, ContextProvider>()
  for (const plugin of PLUGINS) {
    if (!plugin.harness) continue
    const contribution = plugin.harness(createPluginApi(plugin.id))
    for (const agent of contribution.agents ?? []) agents.push({ ...agent, pluginId: plugin.id })
    tools.push(...(contribution.tools ?? []))
    if (contribution.context) contexts.set(plugin.id, contribution.context)
  }
  cached = { agents, tools, contexts, memory: memoryContext }
  return cached
}
