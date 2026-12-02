import { useMemo, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../../i18n'
import type { PluginHostApi } from '../types'
import { useLearn } from './useLearn.ts'
import { mergeByName } from './jsonStore.ts'
import { nameKey, type Point } from './types.ts'

/** Parses an import payload produced by the plugin's prompt. */
function parseImport(raw: string): { points: Point[]; error: string | null } {
  try {
    const parsed = JSON.parse(raw) as { points?: unknown }
    const list = Array.isArray(parsed?.points) ? parsed.points : Array.isArray(parsed) ? parsed : null
    if (!list) return { points: [], error: 'missing "points" array' }

    const now = new Date().toISOString()
    const points: Point[] = []
    for (const item of list as Record<string, unknown>[]) {
      const name = typeof item.name === 'string' ? item.name.trim() : ''
      const statement = typeof item.statement === 'string' ? item.statement.trim() : ''
      if (!name || !statement) continue
      points.push({
        id: crypto.randomUUID(),
        name,
        aliases: Array.isArray(item.aliases) ? item.aliases.filter((a): a is string => typeof a === 'string') : [],
        statement,
        detail: typeof item.detail === 'string' ? item.detail : undefined,
        topics: Array.isArray(item.topics) ? item.topics.filter((a): a is string => typeof a === 'string') : [],
        createdAt: now,
        mastery: 0,
        reviews: 0,
        lastReviewedAt: null,
        dueAt: null,
      })
    }
    return { points, error: points.length === 0 ? 'no valid points' : null }
  } catch (error) {
    return { points: [], error: error instanceof Error ? error.message : 'invalid JSON' }
  }
}

export function LearnPlugin({ api, screen }: { api: PluginHostApi; screen: string }): JSX.Element {
  const t = useT()
  const { store, points, topics, loading, reload } = useLearn(api)
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState('')
  const [preview, setPreview] = useState<{ created: number; merged: number; points: Point[] } | null>(null)
  const [importError, setImportError] = useState<string | null>(null)

  const visible = useMemo(() => {
    const query = nameKey(search)
    if (!query) return points
    return points.filter((point) =>
      nameKey(`${point.name} ${point.aliases.join(' ')} ${point.statement}`).includes(query),
    )
  }, [points, search])

  const topicTitle = new Map(topics.map((topic) => [topic.id, topic.path.join(' / ')]))

  if (screen === 'points') {
    return (
      <div className="plugin-page">
        <h1>{t('plugin.learn.points')}</h1>
        <p className="plugin-page__lead">{t('plugin.learn.pointsLead')}</p>

        <div className="plugin-toolbar">
          <input
            className="plugin-input"
            placeholder={t('plugin.learn.search')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <span className="plugin-count">{t('plugin.learn.count', { n: visible.length })}</span>
        </div>

        {loading ? (
          <p className="plugin-page__meta">{t('plugin.learn.loading')}</p>
        ) : visible.length === 0 ? (
          <p className="plugin-page__meta">{t('plugin.learn.empty')}</p>
        ) : (
          <ul className="pointlist">
            {visible.map((point) => (
              <li key={point.id} className="pointlist__item">
                <div className="pointlist__head">
                  <span className="pointlist__name">{point.name}</span>
                  <span className="pointlist__mastery">{Math.round(point.mastery * 100)}%</span>
                </div>
                <p className="pointlist__statement">{point.statement}</p>
                {point.topics.length > 0 && (
                  <p className="pointlist__topics">
                    {point.topics.map((id) => topicTitle.get(id) ?? id).join(' · ')}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}

        <section className="plugin-import">
          <h2 className="plugin-subtitle">{t('plugin.learn.import')}</h2>
          <textarea
            className="plugin-textarea"
            rows={6}
            placeholder={t('plugin.learn.importPlaceholder')}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value)
              setPreview(null)
              setImportError(null)
            }}
          />
          <div className="plugin-toolbar">
            <button
              type="button"
              className="plugin-button"
              onClick={() => {
                const parsed = parseImport(draft)
                if (parsed.error) {
                  setImportError(parsed.error)
                  setPreview(null)
                  return
                }
                const merged = mergeByName(points, parsed.points)
                setImportError(null)
                setPreview({ created: merged.created, merged: merged.merged, points: merged.points })
              }}
            >
              {t('plugin.learn.preview')}
            </button>
            {preview && (
              <button
                type="button"
                className="plugin-button plugin-button--primary"
                onClick={() => {
                  void store
                    .upsert(preview.points)
                    .then(() => reload())
                    .then(() => {
                      setDraft('')
                      setPreview(null)
                    })
                }}
              >
                {t('plugin.learn.apply', { created: preview.created, merged: preview.merged })}
              </button>
            )}
            {importError && <span className="plugin-error">{importError}</span>}
          </div>
        </section>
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
