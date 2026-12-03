import { useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../../i18n'
import { slugifyPath } from './topics.ts'
import { parseQuestionImport } from './questionImport.ts'
import type { Point, Question, StoredTopic } from './types.ts'

function Shell({
  title,
  children,
  footer,
  onClose,
}: {
  title: string
  children: JSX.Element | JSX.Element[]
  footer: JSX.Element
  onClose: () => void
}): JSX.Element {
  return (
    <div className="modal" role="dialog" aria-modal="true">
      <div className="modal__scrim" onClick={onClose} />
      <div className="modal__panel">
        <header className="modal__head">
          <h2>{title}</h2>
          <button type="button" className="iconbtn iconbtn--sm" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <div className="modal__form">{children}</div>
        <footer className="modal__foot">{footer}</footer>
      </div>
    </div>
  )
}

const field = (label: string, input: JSX.Element, key: string): JSX.Element => (
  <label className="formfield" key={key}>
    <span className="formfield__label">{label}</span>
    {input}
  </label>
)

/** Create a knowledge point. */
export function PointDialog({
  topics,
  onClose,
  onSave,
}: {
  topics: StoredTopic[]
  onClose: () => void
  onSave: (point: Point) => Promise<void> | void
}): JSX.Element {
  const t = useT()
  const [name, setName] = useState('')
  const [aliases, setAliases] = useState('')
  const [statement, setStatement] = useState('')
  const [detail, setDetail] = useState('')
  const [selected, setSelected] = useState<string[]>([])

  const valid = name.trim().length > 0 && statement.trim().length > 0

  return (
    <Shell
      title={t('plugin.learn.newPoint')}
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
              const now = new Date().toISOString()
              void Promise.resolve(
                onSave({
                  id: crypto.randomUUID(),
                  name: name.trim(),
                  aliases: aliases
                    .split(',')
                    .map((alias) => alias.trim())
                    .filter(Boolean),
                  statement: statement.trim(),
                  detail: detail.trim() || undefined,
                  topics: selected,
                  createdAt: now,
                  mastery: 0,
                  reviews: 0,
                  lastReviewedAt: null,
                  dueAt: null,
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
        t('plugin.learn.colName'),
        <input
          className="plugin-input"
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
        />,
        'name',
      )}
      {field(
        t('plugin.learn.fieldAliases'),
        <input
          className="plugin-input"
          placeholder={t('plugin.learn.fieldAliasesHint')}
          value={aliases}
          onChange={(event) => setAliases(event.target.value)}
        />,
        'aliases',
      )}
      {field(
        t('plugin.learn.colStatement'),
        <textarea
          className="plugin-textarea"
          rows={3}
          value={statement}
          onChange={(event) => setStatement(event.target.value)}
        />,
        'statement',
      )}
      {field(
        t('plugin.learn.fieldDetail'),
        <textarea
          className="plugin-textarea"
          rows={2}
          value={detail}
          onChange={(event) => setDetail(event.target.value)}
        />,
        'detail',
      )}
      {field(
        t('plugin.learn.colTopics'),
        <div className="formfield__chips">
          {topics.length === 0 && <span className="ptable__muted">—</span>}
          {topics.map((topic) => {
            const on = selected.includes(topic.id)
            return (
              <button
                key={topic.key}
                type="button"
                className={`chip${on ? ' is-on' : ''}`}
                onClick={() =>
                  setSelected(on ? selected.filter((id) => id !== topic.id) : [...selected, topic.id])
                }
              >
                {topic.path.join(' / ')}
              </button>
            )
          })}
        </div>,
        'topics',
      )}
    </Shell>
  )
}

/** Create a topic, optionally under an existing one. */
export function TopicDialog({
  topics,
  defaultParent,
  onClose,
  onSave,
}: {
  topics: StoredTopic[]
  defaultParent?: string
  onClose: () => void
  onSave: (topic: StoredTopic) => Promise<void> | void
}): JSX.Element {
  const t = useT()
  const [title, setTitle] = useState('')
  const [parent, setParent] = useState(defaultParent ?? '')
  const [concept, setConcept] = useState('')
  const [order, setOrder] = useState('')

  const parentPath = parent ? (topics.find((topic) => topic.key === parent)?.path ?? []) : []
  const path = [...parentPath, title.trim()]
  const valid = title.trim().length > 0

  // Siblings under the chosen parent; default order puts the new one last.
  const siblings = topics.filter(
    (topic) => topic.path.slice(0, -1).join('/') === parentPath.join('/') && topic.path.length === parentPath.length + 1,
  )
  const nextOrder = siblings.reduce((max, topic) => Math.max(max, topic.order ?? 0), 0) + 1

  return (
    <Shell
      title={t('plugin.learn.newTopic')}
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
                  key: path.join('/'),
                  id: slugifyPath(path),
                  path,
                  level: path.length,
                  pageRel: '',
                  concept: concept.trim() || undefined,
                  order: order.trim() === '' ? nextOrder : Number(order),
                  importedAt: new Date().toISOString(),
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
        t('plugin.learn.colTitle'),
        <input
          className="plugin-input"
          autoFocus
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />,
        'title',
      )}
      {field(
        t('plugin.learn.colParent'),
        <select
          className="plugin-select"
          value={parent}
          onChange={(event) => setParent(event.target.value)}
        >
          <option value="">{t('plugin.learn.noParent')}</option>
          {topics.map((topic) => (
            <option key={topic.key} value={topic.key}>
              {topic.path.join(' / ')}
            </option>
          ))}
        </select>,
        'parent',
      )}
      {field(
        t('plugin.learn.fieldOrder'),
        <input
          className="plugin-input"
          type="number"
          placeholder={String(nextOrder)}
          value={order}
          onChange={(event) => setOrder(event.target.value)}
        />,
        'order',
      )}
      {field(
        t('plugin.learn.fieldConcept'),
        <input
          className="plugin-input"
          placeholder={t('plugin.learn.fieldConceptHint')}
          value={concept}
          onChange={(event) => setConcept(event.target.value)}
        />,
        'concept',
      )}
      <div className="formfield">
        <span className="formfield__label">{t('plugin.learn.previewPath')}</span>
        <span className="formfield__path">{path.filter(Boolean).join(' / ') || '—'}</span>
      </div>
    </Shell>
  )
}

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
