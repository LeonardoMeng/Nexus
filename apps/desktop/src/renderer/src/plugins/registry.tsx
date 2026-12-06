import { BookOpenIcon } from '../components/Icons'
import { MemoryPanel } from './learn/MemoryPanel'
import { startDreaming } from './learn/dreamRunner'
import { LearnPlugin } from './learn/LearnPlugin'
import { learnHarness } from './learn/harness.ts'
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
      { id: 'topics', titleKey: 'plugin.learn.topicsMenu' },
      { id: 'points', titleKey: 'plugin.learn.points' },
      { id: 'memory', titleKey: 'plugin.learn.memory' },
      { id: 'settings', titleKey: 'plugin.learn.settings' },
    ],
    View: LearnPlugin,
    harness: learnHarness,
    MemoryView: MemoryPanel,
    background: startDreaming,
  },
]
