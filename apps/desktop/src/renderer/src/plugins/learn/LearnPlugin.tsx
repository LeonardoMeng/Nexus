import { useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../../i18n'
import type { PluginHostApi } from '../types'
import { useLearn } from './useLearn.ts'
import { diffTopics, retargetPoints, type TopicDiff } from './topics.ts'
import type { StoredTopic } from './types.ts'
import { PointsTable } from './PointsTable'
import { ImportDialog } from './ImportDialog'

export function LearnPlugin({ api, screen }: { api: PluginHostApi; screen: string }): JSX.Element {
  const t = useT()
  const { store, points, topics, storedTopics, reload, scan } = useLearn(api)
  const [importOpen, setImportOpen] = useState(false)
  const [topicDiff, setTopicDiff] = useState<TopicDiff | null>(null)
  const [topicBusy, setTopicBusy] = useState(false)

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
    const selected = topicDiff ? [...topicDiff.added, ...topicDiff.changed.map((c) => c.topic)] : []
    const accept = async () => {
      if (!topicDiff) return
      setTopicBusy(true)
      const now = new Date().toISOString()
      const toStore: StoredTopic[] = selected.map((topic) => ({
        key: topic.key,
        id: topic.id,
        path: topic.path,
        level: topic.level,
        pageRel: topic.pageRel,
        importedAt: now,
      }))
      if (toStore.length > 0) await store.upsertTopics(toStore)

      // Points that referenced a moved topic follow it.
      if (topicDiff.changed.length > 0) {
        const { points: nextPoints, touched } = retargetPoints(points, topicDiff.changed)
        if (touched > 0) await store.upsert(nextPoints)
      }

      await reload()
      setTopicDiff(null)
      setTopicBusy(false)
    }

    return (
      <div className="plugin-page">
        <h1>{t('plugin.learn.topicsTitle')}</h1>
        <p className="plugin-page__lead">{t('plugin.learn.topicsLead')}</p>

        <button
          type="button"
          className="plugin-button"
          onClick={() => {
            void scan().then(({ topics: fresh, storedTopics }) =>
              setTopicDiff(diffTopics(fresh, storedTopics)),
            )
          }}
        >
          {t('plugin.learn.scan')}
        </button>

        {topicDiff && topicDiff.added.length === 0 && topicDiff.changed.length === 0 && (
          <p className="plugin-page__meta">{t('plugin.learn.topicsClean', { n: topicDiff.unchanged })}</p>
        )}

        {topicDiff && topicDiff.added.length > 0 && (
          <section className="topicgroup">
            <h2 className="plugin-subtitle">{t('plugin.learn.topicsNew', { n: topicDiff.added.length })}</h2>
            <ul className="topiclist">
              {topicDiff.added.map((topic) => (
                <li key={topic.key} className="topiclist__item">
                  <span className="topiclist__path">{topic.path.join(' / ')}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {topicDiff && topicDiff.changed.length > 0 && (
          <section className="topicgroup">
            <h2 className="plugin-subtitle">
              {t('plugin.learn.topicsChanged', { n: topicDiff.changed.length })}
            </h2>
            <ul className="topiclist">
              {topicDiff.changed.map((change) => (
                <li key={change.topic.key} className="topiclist__item">
                  <span className="topiclist__path">{change.previous.path.join(' / ')}</span>
                  <span className="topiclist__arrow">→</span>
                  <span className="topiclist__path">{change.topic.path.join(' / ')}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {topicDiff && selected.length > 0 && (
          <div className="plugin-toolbar">
            <button
              type="button"
              className="plugin-button plugin-button--primary"
              disabled={topicBusy}
              onClick={() => void accept()}
            >
              {t('plugin.learn.acceptTopics', { n: selected.length })}
            </button>
          </div>
        )}
      </div>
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
        {t('plugin.learn.reviewPending', { n: points.filter((point) => point.reviews === 0).length })}
      </p>
    </div>
  )
}
