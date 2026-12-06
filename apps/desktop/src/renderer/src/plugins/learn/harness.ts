import type { AgentContextInput, HarnessContribution } from '../../agent/registry.ts'
import type { PluginHostApi } from '../types'
import { learnTools } from './agentTools.ts'
import { memoryTools } from './memoryTools.ts'
import type { PointStore } from './store.ts'
import { createLearnStore, createMemoryStore } from './storeFactory.ts'
import { nameKey } from './types.ts'

/**
 * The tutor's skill until it gets a skill file of its own. The memory part is
 * about purpose, not procedure: what is worth keeping and why.
 */
const TUTOR_SKILL = [
  'You are a tutor inside a note-taking app. The learner wrote the notes; you help them check',
  'whether they really understand them.',
  'Use the tools to look at the notes and at what the learner already knows before you answer.',
  'Prefer asking the learner a question over explaining, unless they ask you to explain.',
  '',
  'You have a memory of this learner from earlier conversations, so that each conversation can',
  'pick up where the last ones left off. Read it before you plan your questions (recall,',
  'search_memory; search_chats to check what was actually said). When you learn something that',
  'would change how you teach this person next time (where they get stuck, a misconception, an',
  'explanation that finally worked, how they like to learn), save it with remember. Do not',
  'remember what the notes or their review scores already say, and do not remember small talk.',
].join('\n')

/** Most knowledge points whose memory pages go into one prompt. */
const MAX_CONTEXT_POINTS = 12

/** Points in play for one message: those of the page's topics, and those named in the message. */
export async function pointsInPlay(store: PointStore, pageRel: string | null, userText: string): Promise<string[]> {
  const [points, topics] = [await store.all(), await store.allTopics()]
  const onPage = new Set(topics.filter((topic) => pageRel && topic.pageRel === pageRel).map((topic) => topic.id))
  const text = nameKey(userText)
  const ids: string[] = []
  for (const point of points) {
    const named = [point.name, ...point.aliases].some((name) => {
      const key = nameKey(name)
      return key.length > 1 && text.includes(key)
    })
    if (named) ids.unshift(point.id)
    else if (point.topics.some((id) => onPage.has(id))) ids.push(point.id)
  }
  return ids.slice(0, MAX_CONTEXT_POINTS)
}

/**
 * Learn's part in the harness: the tutor agent, read-only tools over the
 * knowledge bank and the learner's progress, the memory tools, and the
 * memory itself put into the tutor's prompt.
 *
 * The tools open a fresh store per call, so they always see what the Learn
 * screens last wrote (each store caches its own reads).
 */
export function learnHarness(api: PluginHostApi): HarnessContribution {
  const open = async (): Promise<PointStore> => {
    const store = createLearnStore(api)
    await store.init()
    return store
  }
  const memory = createMemoryStore(api)
  return {
    agents: [{ id: 'learn.tutor', titleKey: 'plugin.learn.tutorAgent', skill: TUTOR_SKILL }],
    tools: [...learnTools(open), ...memoryTools(memory)],
    context: async ({ pageRel, userText, maxChars }: AgentContextInput) => {
      const ids = await pointsInPlay(await open(), pageRel, userText).catch(() => [])
      return memory.context(ids, maxChars)
    },
  }
}
