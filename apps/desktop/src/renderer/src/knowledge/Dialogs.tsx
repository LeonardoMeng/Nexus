import { useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../i18n'
import { Modal as Shell, formField as field } from '../components/Modal'
import { slugifyPath } from '../learner/topics.ts'
import type { KnowledgePoint, StoredTopic } from '../learner/types.ts'

/** Create a knowledge point. */
export function PointDialog({
  topics,
  points = [],
  onClose,
  onSave,
}: {
  topics: StoredTopic[]
  /** Existing points, to choose prerequisites from. */
  points?: KnowledgePoint[]
  onClose: () => void
  onSave: (point: KnowledgePoint) => Promise<void> | void
}): JSX.Element {
  const t = useT()
  const [name, setName] = useState('')
  const [aliases, setAliases] = useState('')
  const [statement, setStatement] = useState('')
  const [detail, setDetail] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [prerequisites, setPrerequisites] = useState<string[]>([])

  const valid = name.trim().length > 0 && statement.trim().length > 0

  return (
    <Shell
      title={t('knowledge.newPoint')}
      onClose={onClose}
      footer={
        <>
          <span className="modal__spacer" />
          <button type="button" className="plugin-button" onClick={onClose}>
            {t('knowledge.cancel')}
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
                  ...(prerequisites.length > 0 ? { prerequisites } : {}),
                  createdAt: now,
                }),
              ).then(onClose)
            }}
          >
            {t('knowledge.save')}
          </button>
        </>
      }
    >
      {field(
        t('knowledge.colName'),
        <input
          className="plugin-input"
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
        />,
        'name',
      )}
      {field(
        t('knowledge.fieldAliases'),
        <input
          className="plugin-input"
          placeholder={t('knowledge.fieldAliasesHint')}
          value={aliases}
          onChange={(event) => setAliases(event.target.value)}
        />,
        'aliases',
      )}
      {field(
        t('knowledge.colStatement'),
        <textarea
          className="plugin-textarea"
          rows={3}
          value={statement}
          onChange={(event) => setStatement(event.target.value)}
        />,
        'statement',
      )}
      {field(
        t('knowledge.fieldDetail'),
        <textarea
          className="plugin-textarea"
          rows={2}
          value={detail}
          onChange={(event) => setDetail(event.target.value)}
        />,
        'detail',
      )}
      {field(
        t('knowledge.colTopics'),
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
      {field(
        t('knowledge.colPrerequisites'),
        <div className="formfield__chips">
          {prerequisites.map((id) => (
            <button
              key={id}
              type="button"
              className="chip is-on"
              title={t('knowledge.delete')}
              onClick={() => setPrerequisites(prerequisites.filter((entry) => entry !== id))}
            >
              {points.find((point) => point.id === id)?.name ?? id} ×
            </button>
          ))}
          <select
            className="plugin-select"
            value=""
            onChange={(event) => {
              if (event.target.value) setPrerequisites([...prerequisites, event.target.value])
            }}
          >
            <option value="">{t('knowledge.addPrerequisite')}</option>
            {points
              .filter((point) => !prerequisites.includes(point.id))
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((point) => (
                <option key={point.id} value={point.id}>
                  {point.name}
                </option>
              ))}
          </select>
        </div>,
        'prerequisites',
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
      title={t('knowledge.newTopic')}
      onClose={onClose}
      footer={
        <>
          <span className="modal__spacer" />
          <button type="button" className="plugin-button" onClick={onClose}>
            {t('knowledge.cancel')}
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
            {t('knowledge.save')}
          </button>
        </>
      }
    >
      {field(
        t('knowledge.colTitle'),
        <input
          className="plugin-input"
          autoFocus
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />,
        'title',
      )}
      {field(
        t('knowledge.colParent'),
        <select
          className="plugin-select"
          value={parent}
          onChange={(event) => setParent(event.target.value)}
        >
          <option value="">{t('knowledge.noParent')}</option>
          {topics.map((topic) => (
            <option key={topic.key} value={topic.key}>
              {topic.path.join(' / ')}
            </option>
          ))}
        </select>,
        'parent',
      )}
      {field(
        t('knowledge.fieldOrder'),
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
        t('knowledge.fieldConcept'),
        <input
          className="plugin-input"
          placeholder={t('knowledge.fieldConceptHint')}
          value={concept}
          onChange={(event) => setConcept(event.target.value)}
        />,
        'concept',
      )}
      <div className="formfield">
        <span className="formfield__label">{t('knowledge.previewPath')}</span>
        <span className="formfield__path">{path.filter(Boolean).join(' / ') || '—'}</span>
      </div>
    </Shell>
  )
}
