import { useMemo, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../i18n'
import type { KnowledgePoint, StoredTopic } from '../learner/types.ts'
import { mergeByName } from '../learner/store.ts'
import { slugifyPath } from '../learner/topics.ts'

export interface ParsedImport {
  points: KnowledgePoint[]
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
          order: typeof entry.order === 'number' ? entry.order : undefined,
        })
      }
    }

    if (!list) {
      return { points: [], topics, error: topics.length > 0 ? null : 'missing "points" array' }
    }

    const now = new Date().toISOString()
    const points: KnowledgePoint[] = []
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
  existing: KnowledgePoint[]
  existingTopics: StoredTopic[]
  onClose: () => void
  onConfirm: (points: KnowledgePoint[], topics: StoredTopic[]) => Promise<void> | void
}): JSX.Element {
  const t = useT()
  const [draft, setDraft] = useState('')

  /**
   * Parsed as you type: a separate "Preview" step made the Import button look
   * dead until it had been clicked, which read as "nothing happens".
   */
  const parsed = useMemo(() => (draft.trim() ? parseImport(draft) : null), [draft])
  const preview = useMemo(() => {
    if (!parsed || parsed.error) return null
    const merged = mergeByName(existing, parsed.points)
    const known = new Set(existingTopics.map((topic) => topic.key))
    return {
      created: merged.created,
      merged: merged.merged,
      points: merged.points,
      topics: parsed.topics,
      newTopics: parsed.topics.filter((topic) => !known.has(topic.key)).length,
    }
  }, [parsed, existing, existingTopics])

  return (
    <div className="modal" role="dialog" aria-modal="true">
      <div className="modal__scrim" onClick={onClose} />
      <div className="modal__panel">
        <header className="modal__head">
          <h2>{t('knowledge.import')}</h2>
          <button type="button" className="iconbtn iconbtn--sm" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        <textarea
          className="plugin-textarea modal__body"
          rows={10}
          autoFocus
          placeholder={t('knowledge.importPlaceholder')}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />

        <footer className="modal__foot">
          {parsed?.error ? (
            <span className="plugin-error">{parsed.error}</span>
          ) : preview ? (
            <span className="modal__summary">
              {t('knowledge.previewTopics', { n: preview.newTopics })} ·{' '}
              {t('knowledge.previewSummary', {
                created: preview.created,
                merged: preview.merged,
              })}
            </span>
          ) : (
            <span className="modal__summary">{t('knowledge.importHint')}</span>
          )}
          <span className="modal__spacer" />
          <button type="button" className="plugin-button" onClick={onClose}>
            {t('knowledge.cancel')}
          </button>
          <button
            type="button"
            className="plugin-button plugin-button--primary"
            disabled={!preview || (preview.created === 0 && preview.newTopics === 0)}
            onClick={() => {
              if (!preview) return
              void Promise.resolve(onConfirm(preview.points, preview.topics)).then(onClose)
            }}
          >
            {t('knowledge.applyShort')}
          </button>
        </footer>
      </div>
    </div>
  )
}
