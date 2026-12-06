import { useApp } from '../store'
import { dream, type DreamDeps } from './dream.ts'
import type { DreamRun } from './memory.ts'
import { learner } from './host.ts'
import { pointsInPlay } from './tutor.ts'

/** How often the app checks whether a daily run is due. */
const CHECK_EVERY_MS = 60 * 60 * 1000
/** First check after a workspace opens, so start-up stays quick. */
const FIRST_CHECK_MS = 60 * 1000

/** One run at a time, whether started by the timer or from the memory page. */
let running: Promise<DreamRun | null> | null = null

function deps(): DreamDeps {
  const { knowledge, memory } = learner()
  return {
    memory,
    chats: { list: () => window.api.chats.list(), read: (id) => window.api.chats.read(id) },
    // The harness's model (Chat settings), not any plugin's.
    chat: (request) => window.api.llm.chat(request, 'agent'),
    points: async () => {
      const [points, mastery] = [await knowledge.points(), await knowledge.mastery()]
      return points.map((point) => ({
        ...point,
        mastery: mastery[point.id]?.mastery ?? 0,
        reviews: mastery[point.id]?.evidence ?? 0,
      }))
    },
    pointsInPlay: async (pageRel, text) => {
      const onPage = pageRel ? await learner().onPage(pageRel) : []
      return pointsInPlay(await knowledge.points(), new Set(onPage.map((point) => point.id)), text)
    },
    evidenceSince: (since) => knowledge.evidence({ ...(since ? { since } : {}), limit: 1000 }),
    language: useApp.getState().locale === 'zh' ? 'zh' : 'en',
  }
}

/** Sort memory now (from the page) or only if due (from the timer). */
export function runDream(force: boolean): Promise<DreamRun | null> {
  if (running) return running
  running = dream(deps(), { force }).finally(() => {
    running = null
  })
  return running
}

export function isDreaming(): boolean {
  return running !== null
}

/** Check after a workspace opens, then every hour; runs at most once a day. */
export function startDreaming(): () => void {
  const tick = (): void => {
    void runDream(false).catch((error: unknown) => console.warn('[learner] memory sorting failed', error))
  }
  const first = setTimeout(tick, FIRST_CHECK_MS)
  const timer = setInterval(tick, CHECK_EVERY_MS)
  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
