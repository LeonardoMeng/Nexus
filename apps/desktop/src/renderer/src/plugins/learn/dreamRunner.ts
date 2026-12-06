import { useApp } from '../../store'
import type { PluginHostApi } from '../types'
import { dream, type DreamDeps } from './dream.ts'
import type { DreamRun } from './memory.ts'
import { pointsInPlay } from './harness.ts'
import { createLearnStore, createMemoryStore } from './storeFactory.ts'

/** How often the app checks whether a daily run is due. */
const CHECK_EVERY_MS = 60 * 60 * 1000
/** First check after a workspace opens, so start-up stays quick. */
const FIRST_CHECK_MS = 60 * 1000

/** One run at a time, whether started by the timer or from the memory page. */
let running: Promise<DreamRun | null> | null = null

function deps(api: PluginHostApi): DreamDeps {
  const open = async () => {
    const store = createLearnStore(api)
    await store.init()
    return store
  }
  return {
    memory: createMemoryStore(api),
    chats: api.chats,
    chat: (request) => api.model.chat(request),
    points: async () => (await open()).all(),
    pointsInPlay: async (pageRel, text) => pointsInPlay(await open(), pageRel, text),
    language: useApp.getState().locale === 'zh' ? 'zh' : 'en',
  }
}

/** Sort memory now (from the page) or only if due (from the timer). */
export function runDream(api: PluginHostApi, force: boolean): Promise<DreamRun | null> {
  if (running) return running
  running = dream(deps(api), { force }).finally(() => {
    running = null
  })
  return running
}

export function isDreaming(): boolean {
  return running !== null
}

/** Learn's background work: check after opening, then every hour; runs at most once a day. */
export function startDreaming(api: PluginHostApi): () => void {
  const tick = (): void => {
    void runDream(api, false).catch((error: unknown) => console.warn('[learn] memory sorting failed', error))
  }
  const first = setTimeout(tick, FIRST_CHECK_MS)
  const timer = setInterval(tick, CHECK_EVERY_MS)
  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
