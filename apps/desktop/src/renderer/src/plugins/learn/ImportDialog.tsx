import { useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../../i18n'
import type { Point, StoredTopic } from './types.ts'
import { mergeByName } from './jsonStore.ts'
import { slugifyPath } from './topics.ts'

export interface ParsedImport {
  points: Point[]
  /** Topics declared in the payload, keyed by their path. */
  topics: StoredTopic[]
  error: string | null
}

/**
 * Reads the prompt's payload.
 *
 * Shape (see docs/plugins/learn-import-example.json):
 *   { "root": "AI", "topics": [{ "title", "parent" }], "points": [{ … }] }
 * Topic ids are slugs of their full path, so a topic can be referenced from a
 * point by writing the path in `topics`.
 */
export function parseImport(raw: string): ParsedImport {
  try {
    const parsed = JSON.parse(raw) as { points?: unknown; topics?: unknown; root?: unknown }
    const list = Array.isArray(parsed?.points) ? parsed.points : Array.isArray(parsed) ? parsed : null
    const rootTitle = typeof parsed?.root === 'string' ? parsed.root : ''

    const topics: StoredTopic[] = []
    if (Array.isArray(parsed?.topics)) {
      const now = new Date().toISOString()
      if (rootTitle) {
        topics.push({
          key: rootTitle,
          id: slugifyPath([rootTitle]),
          path: [rootTitle],
          level: 1,
          pageRel: '',
          importedAt: now,
        })
      }
      for (const entry of parsed.topics as Record<string, unknown>[]) {
        const title = typeof entry.title === 'string' ? entry.title.trim() : ''
        if (!title) continue
        const parent = typeof entry.parent === 'string' ? entry.parent : rootTitle
        const path = [...(parent ? parent.split('/') : []), title]
        topics.push({
          key: path.join('/'),
          id: slugifyPath(path),
          path,
          level: path.length,
          pageRel: '',
          importedAt: now,
        })
      }
    }

    if (!list) {
      return { points: [], topics, error: topics.length > 0 ? null : 'missing "points" array' }
    }

    const now = new Date().toISOString()
    const points: Point[] = []
    for (const item of list as Record<string, unknown>[]) {
      const name = typeof item.name === 'string' ? item.name.trim() : ''
      const statement = typeof item.statement === 'string' ? item.statement.trim() : ''
      if (!name || !statement) continue
      points.push({
        id: crypto.randomUUID(),
        name,
        aliases: Array.isArray(item.aliases)
          ? item.aliases.filter((a): a is string => typeof a === 'string')
          : [],
        statement,
        detail: typeof item.detail === 'string' ? item.detail : undefined,
        topics: Array.isArray(item.topics)
          ? item.topics.filter((a): a is string => typeof a === 'string')
          : [],
        createdAt: now,
        mastery: 0,
        reviews: 0,
        lastReviewedAt: null,
        dueAt: null,
      })
    }
    return {
      points,
      topics,
      error: points.length === 0 && topics.length === 0 ? 'no valid entries' : null,
    }
  } catch (error) {
    return { points: [], topics: [], error: error instanceof Error ? error.message : 'invalid JSON' }
  }
}

export function ImportDialog({
  existing,
  existingTopics,
  onClose,
  onConfirm,
}: {
  existing: Point[]
  existingTopics: StoredTopic[]
  onClose: () => void
  onConfirm: (points: Point[], topics: StoredTopic[]) => Promise<void> | void
}): JSX.Element {
  const t = useT()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<{
    created: number
    merged: number
    points: Point[]
    topics: StoredTopic[]
    newTopics: number
  } | null>(null)

  return (
    <div className="modal" role="dialog" aria-modal="true">
      <div className="modal__scrim" onClick={onClose} />
      <div className="modal__panel">
        <header className="modal__head">
          <h2>{t('plugin.learn.import')}</h2>
          <button type="button" className="iconbtn iconbtn--sm" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        <textarea
          className="plugin-textarea modal__body"
          rows={10}
          autoFocus
          placeholder={t('plugin.learn.importPlaceholder')}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value)
            setPreview(null)
            setError(null)
          }}
        />

        <footer className="modal__foot">
          {preview && (
            <span className="modal__summary">
              {t('plugin.learn.previewTopics', { n: preview.newTopics })} ·{' '}
              {t('plugin.learn.previewSummary', {
                created: preview.created,
                merged: preview.merged,
              })}
            </span>
          )}
          {error && <span className="plugin-error">{error}</span>}
          <span className="modal__spacer" />
          <button
            type="button"
            className="plugin-button"
            onClick={() => {
              const parsed = parseImport(draft)
              if (parsed.error) {
                setError(parsed.error)
                setPreview(null)
                return
              }
              setError(null)
              const merged = mergeByName(existing, parsed.points)
              const known = new Set(existingTopics.map((topic) => topic.key))
              setPreview({
                created: merged.created,
                merged: merged.merged,
                points: merged.points,
                topics: parsed.topics,
                newTopics: parsed.topics.filter((topic) => !known.has(topic.key)).length,
              })
            }}
          >
            {t('plugin.learn.preview')}
          </button>
          <button
            type="button"
            className="plugin-button plugin-button--primary"
            disabled={!preview}
            onClick={() => {
              if (!preview) return
              void Promise.resolve(onConfirm(preview.points, preview.topics)).then(onClose)
            }}
          >
            {t('plugin.learn.applyShort')}
          </button>
        </footer>
      </div>
    </div>
  )
}
