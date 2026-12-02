import { BookOpenIcon } from '../components/Icons'
import { LearnPlugin } from './learn/LearnPlugin'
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
      { id: 'review', titleKey: 'plugin.learn.review' },
      { id: 'points', titleKey: 'plugin.learn.points' },
      { id: 'topics', titleKey: 'plugin.learn.topicsMenu' },
      { id: 'settings', titleKey: 'plugin.learn.settings' },
    ],
    View: LearnPlugin,
  },
]
