import type { HarnessContribution } from '../../agent/registry.ts'
import type { PluginHostApi } from '../types'
import { learnTools } from './agentTools.ts'
import { createLearnStore } from './storeFactory.ts'

/**
 * Placeholder skill until the Socratic tutor (A3) gets a skill file of its own.
 */
const TUTOR_SKILL = [
  'You are a tutor inside a note-taking app. The learner wrote the notes; you help them check',
  'whether they really understand them.',
  'Use the tools to look at the notes and at what the learner already knows before you answer.',
  'Prefer asking the learner a question over explaining, unless they ask you to explain.',
].join(' ')

/**
 * Learn's part in the harness: the tutor agent and read-only tools over the
 * knowledge bank and the learner's progress.
 *
 * The tools open a fresh store per call, so they always see what the Learn
 * screens last wrote (each store caches its own reads).
 */
export function learnHarness(api: PluginHostApi): HarnessContribution {
  return {
    agents: [{ id: 'learn.tutor', titleKey: 'plugin.learn.tutorAgent', skill: TUTOR_SKILL }],
    tools: learnTools(async () => {
      const store = createLearnStore(api)
      await store.init()
      return store
    }),
  }
}
