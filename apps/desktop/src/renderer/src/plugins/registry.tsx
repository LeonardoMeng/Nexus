import { BookOpenIcon } from '../components/Icons'
import { LearnPlugin } from './learn/LearnPlugin'
import { learnTools } from './learn/tools.ts'
import type { PluginDefinition } from './types'

/**
 * Installed plugins.
 *
 * The shell renders whatever is registered here — no `if (id === …)` in the
 * sidebar or the main area.
 */
export const PLUGINS: PluginDefinition[] = [
  {
    id: 'learn',
    titleKey: 'plugin.learn.title',
    icon: <BookOpenIcon size={15} />,
    screens: [
      { id: 'dashboard', titleKey: 'plugin.learn.dashboard' },
      { id: 'practice', titleKey: 'plugin.learn.practice', groupKey: 'plugin.learn.review' },
      { id: 'bank', titleKey: 'plugin.learn.bank', groupKey: 'plugin.learn.review' },
      { id: 'mistakes', titleKey: 'plugin.learn.mistakes', groupKey: 'plugin.learn.review' },
      { id: 'settings', titleKey: 'plugin.learn.settings' },
    ],
    View: LearnPlugin,
    topicActions: [{ id: 'practice', labelKey: 'plugin.learn.practice', screen: 'practice' }],
    // The tutor may suggest questions for Learn's bank (accepted in Chat).
    harness: (api) => ({ tools: learnTools(api) }),
  },
]
