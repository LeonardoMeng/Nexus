import { useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../../i18n'
import type { Point } from './types.ts'
import { mergeByName } from './jsonStore.ts'

/** Parses the payload produced by the plugin's prompt. */
export function parseImport(raw: string): { points: Point[]; error: string | null } {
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
    return { points, error: points.length === 0 ? 'no valid points' : null }
  } catch (error) {
    return { points: [], error: error instanceof Error ? error.message : 'invalid JSON' }
  }
}

export function ImportDialog({
  existing,
  onClose,
  onConfirm,
}: {
  existing: Point[]
  onClose: () => void
  onConfirm: (points: Point[]) => Promise<void> | void
}): JSX.Element {
  const t = useT()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ created: number; merged: number; points: Point[] } | null>(
    null,
  )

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
              setPreview({ created: merged.created, merged: merged.merged, points: merged.points })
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
              void Promise.resolve(onConfirm(preview.points)).then(onClose)
            }}
          >
            {t('plugin.learn.applyShort')}
          </button>
        </footer>
      </div>
    </div>
  )
}
