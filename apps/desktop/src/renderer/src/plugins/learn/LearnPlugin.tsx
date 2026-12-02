import { useState } from 'react'
import { useApp } from '../../store'
import type { JSX } from 'react'
import { useT } from '../../i18n'
import type { PluginHostApi } from '../types'
import { useLearn } from './useLearn.ts'
import { PointsTable } from './PointsTable'
import { TopicsPanel } from './TopicsPanel'
import { ImportDialog } from './ImportDialog'

export function LearnPlugin({ api, screen }: { api: PluginHostApi; screen: string }): JSX.Element {
  const t = useT()
  const { store, points, topics, storedTopics, reload } = useLearn(api)
  const setScreen = useApp((state) => state.setPluginScreen)
  const [practiceTopic, setPracticeTopic] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)

  if (screen === 'points') {
    return (
      <div className="plugin-page">
        <h1>{t('plugin.learn.points')}</h1>
        <p className="plugin-page__lead">{t('plugin.learn.pointsLead')}</p>
        <PointsTable points={points} topics={topics} onImport={() => setImportOpen(true)} />
        {importOpen && (
          <ImportDialog
            existing={points}
            existingTopics={storedTopics}
            onClose={() => setImportOpen(false)}
            onConfirm={async (nextPoints, nextTopics) => {
              if (nextTopics.length > 0) await store.upsertTopics(nextTopics)
              if (nextPoints.length > 0) await store.upsert(nextPoints)
              await reload()
            }}
          />
        )}
      </div>
    )
  }

  if (screen === 'dashboard') {
    const mastered = points.filter((point) => point.mastery >= 0.7).length
    const started = points.filter((point) => point.reviews > 0).length
    return (
      <div className="plugin-page">
        <h1>{t('plugin.learn.dashboard')}</h1>
        <p className="plugin-page__lead">{t('plugin.learn.dashboardLead')}</p>
        <dl className="plugin-facts">
          <div>
            <dt>{t('plugin.learn.pointsCount')}</dt>
            <dd>{points.length}</dd>
          </div>
          <div>
            <dt>{t('plugin.learn.started')}</dt>
            <dd>{started}</dd>
          </div>
          <div>
            <dt>{t('plugin.learn.mastered')}</dt>
            <dd>{mastered}</dd>
          </div>
          <div>
            <dt>{t('plugin.learn.topics')}</dt>
            <dd>{topics.length}</dd>
          </div>
        </dl>
      </div>
    )
  }

  if (screen === 'topics') {
    return (
      <TopicsPanel
        topics={storedTopics}
        points={points}
        onPractice={(key) => {
          setPracticeTopic(key)
          setScreen('review')
        }}
        onImport={async (nextPoints, nextTopics) => {
          if (nextTopics.length > 0) await store.upsertTopics(nextTopics)
          if (nextPoints.length > 0) await store.upsert(nextPoints)
          await reload()
        }}
      />
    )
  }

  if (screen === 'settings') {
    return (
      <div className="plugin-page">
        <h1>{t('plugin.learn.settings')}</h1>
        <p className="plugin-page__lead">{t('plugin.learn.settingsLead')}</p>
        <dl className="plugin-facts">
          <div>
            <dt>{t('plugin.learn.topics')}</dt>
            <dd>{topics.length}</dd>
          </div>
          <div>
            <dt>{t('plugin.learn.pointsCount')}</dt>
            <dd>{points.length}</dd>
          </div>
          <div>
            <dt>{t('plugin.learn.backend')}</dt>
            <dd>{store.kind}</dd>
          </div>
        </dl>
      </div>
    )
  }

  return (
    <div className="plugin-page">
      <h1>{t('plugin.learn.review')}</h1>
      <p className="plugin-page__lead">{t('plugin.learn.reviewLead')}</p>
      <p className="plugin-page__meta">
        {practiceTopic
          ? t('plugin.learn.practiceScope', { topic: practiceTopic })
          : t('plugin.learn.reviewPending', {
              n: points.filter((point) => point.reviews === 0).length,
            })}
      </p>
    </div>
  )
}
