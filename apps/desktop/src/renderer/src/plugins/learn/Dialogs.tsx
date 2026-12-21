import { useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../../i18n'
import { Modal as Shell, formField as field } from '../../components/Modal'
import { parseQuestionImport } from './questionImport.ts'
import type { Point, Question } from './types.ts'

/** Create a question, optionally bound to several knowledge points. */
export function QuestionDialog({
  points,
  onClose,
  onSave,
}: {
  points: Point[]
  onClose: () => void
  onSave: (question: Question) => Promise<void> | void
}): JSX.Element {
  const t = useT()
  const [prompt, setPrompt] = useState('')
  const [reference, setReference] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [search, setSearch] = useState('')

  const visible = points.filter((point) =>
    search.trim() === '' ? true : point.name.toLowerCase().includes(search.trim().toLowerCase()),
  )
  const valid = prompt.trim().length > 0 && reference.trim().length > 0

  return (
    <Shell
      title={t('plugin.learn.newQuestion')}
      onClose={onClose}
      footer={
        <>
          <span className="modal__spacer" />
          <button type="button" className="plugin-button" onClick={onClose}>
            {t('plugin.learn.cancel')}
          </button>
          <button
            type="button"
            className="plugin-button plugin-button--primary"
            disabled={!valid}
            onClick={() => {
              void Promise.resolve(
                onSave({
                  id: crypto.randomUUID(),
                  pointIds: selected,
                  type: 'explain',
                  prompt: prompt.trim(),
                  reference: reference.trim(),
                  origin: 'manual',
                  createdAt: new Date().toISOString(),
                  attempts: 0,
                  lastScore: null,
                  wrongCount: 0,
                  bookmarked: false,
                }),
              ).then(onClose)
            }}
          >
            {t('plugin.learn.save')}
          </button>
        </>
      }
    >
      {field(
        t('plugin.learn.colPrompt'),
        <input
          className="plugin-input"
          autoFocus
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
        />,
        'prompt',
      )}
      {field(
        t('plugin.learn.reference'),
        <textarea
          className="plugin-textarea"
          rows={3}
          value={reference}
          onChange={(event) => setReference(event.target.value)}
        />,
        'reference',
      )}
      {field(
        t('plugin.learn.colPoint'),
        <div className="formfield__chips">
          <input
            className="plugin-input"
            placeholder={t('plugin.learn.searchPoints')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div className="formfield__chips">
            {visible.length === 0 && <span className="ptable__muted">—</span>}
            {visible.map((point) => {
              const on = selected.includes(point.id)
              return (
                <button
                  key={point.id}
                  type="button"
                  className={`chip${on ? ' is-on' : ''}`}
                  onClick={() =>
                    setSelected(
                      on ? selected.filter((id) => id !== point.id) : [...selected, point.id],
                    )
                  }
                >
                  {point.name}
                </button>
              )
            })}
          </div>
        </div>,
        'points',
      )}
    </Shell>
  )
}

/** Paste a batch of questions; points are matched by name. */
export function QuestionImportDialog({
  points,
  existing,
  onClose,
  onImport,
}: {
  points: Point[]
  existing: Question[]
  onClose: () => void
  onImport: (questions: Question[]) => Promise<void> | void
}): JSX.Element {
  const t = useT()
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const parsed = draft.trim() ? parseQuestionImport(draft, points, existing) : null

  return (
    <Shell
      title={t('plugin.learn.importQuestions')}
      onClose={onClose}
      footer={
        <>
          {parsed?.error ? (
            <span className="plugin-error">{parsed.error}</span>
          ) : parsed ? (
            <span className="modal__summary">
              {t('plugin.learn.importSummary', {
                n: parsed.questions.length,
                dup: parsed.duplicates,
                unknown: parsed.unknownPoints.length,
              })}
            </span>
          ) : (
            <span className="modal__summary">{t('plugin.learn.importQuestionsHint')}</span>
          )}
          <span className="modal__spacer" />
          <button type="button" className="plugin-button" onClick={onClose}>
            {t('plugin.learn.cancel')}
          </button>
          <button
            type="button"
            className="plugin-button plugin-button--primary"
            disabled={!parsed || parsed.questions.length === 0 || busy}
            onClick={() => {
              if (!parsed) return
              setBusy(true)
              void Promise.resolve(onImport(parsed.questions)).then(() => {
                setBusy(false)
                onClose()
              })
            }}
          >
            {t('plugin.learn.applyShort')}
          </button>
        </>
      }
    >
      <textarea
        className="plugin-textarea"
        rows={12}
        autoFocus
        placeholder={'{\n  "version": 1,\n  "questions": [\n    { "prompt": "…", "reference": "…", "points": ["Mean Squared Error"] }\n  ]\n}'}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
    </Shell>
  )
}
