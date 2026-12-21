import { useMemo, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../i18n'
import type { KnowledgePoint, StoredTopic } from '../learner/types.ts'
import { parseImport, planImport } from '../learner/importFormat.ts'

export { parseImport } from '../learner/importFormat.ts'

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
    return planImport(parsed, existing, existingTopics)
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
