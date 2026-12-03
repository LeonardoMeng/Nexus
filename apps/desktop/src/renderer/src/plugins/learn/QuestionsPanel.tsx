import { useMemo, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../../i18n'
import { PlusIcon } from '../../components/Icons'
import { inMistakeBook } from './questions.ts'
import type { Point, Question } from './types.ts'

/**
 * The question bank and the mistake book are the same table: the book is just
 * the bank with a filter that cannot be turned off.
 */
export function QuestionsPanel({
  mode,
  questions,
  points,
  onBookmark,
  onDelete,
  onPractice,
  onNew,
  onImport,
}: {
  mode: 'bank' | 'mistakes'
  questions: Question[]
  points: Point[]
  onBookmark: (question: Question, bookmarked: boolean) => void
  onDelete: (question: Question) => void
  onPractice: () => void
  onNew: () => void
  onImport: () => void
}): JSX.Element {
  const t = useT()
  const [search, setSearch] = useState('')
  /** Bookmark toggles show immediately; the write lands a moment later. */
  const [pending, setPending] = useState<Record<string, boolean>>({})

  const pointById = useMemo(() => new Map(points.map((point) => [point.id, point])), [points])

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return questions
      .filter((question) => (mode === 'mistakes' ? inMistakeBook(question) : true))
      .filter((question) => {
        if (!query) return true
        const names = question.pointIds
          .map((id) => pointById.get(id)?.name ?? '')
          .join(' ')
          .toLowerCase()
        return (
          question.prompt.toLowerCase().includes(query) ||
          question.reference.toLowerCase().includes(query) ||
          names.includes(query)
        )
      })
      .sort((a, b) => b.wrongCount - a.wrongCount || a.prompt.localeCompare(b.prompt))
  }, [questions, points, mode, search, pointById])

  return (
    <div className="plugin-page">
      <h1>{t(mode === 'bank' ? 'plugin.learn.bank' : 'plugin.learn.mistakes')}</h1>
      <p className="plugin-page__lead">
        {t(mode === 'bank' ? 'plugin.learn.bankLead' : 'plugin.learn.mistakesLead')}
      </p>

      <div className="ptable__bar">
        <input
          className="plugin-input ptable__search"
          placeholder={t('plugin.learn.search')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <span className="plugin-count">{t('plugin.learn.questionCount', { n: rows.length })}</span>
        <span className="modal__spacer" />
        {mode === 'bank' && (
          <>
            <button type="button" className="plugin-button" onClick={onImport}>
              {t('plugin.learn.importButton')}
            </button>
            <button type="button" className="plugin-button plugin-button--primary" onClick={onNew}>
              <PlusIcon size={13} /> {t('plugin.learn.newQuestion')}
            </button>
          </>
        )}
        <button type="button" className="plugin-button" onClick={onPractice}>
          {t('plugin.learn.startReview')}
        </button>
      </div>

      {rows.length === 0 ? (
        <p className="plugin-page__meta">
          {t(mode === 'bank' ? 'plugin.learn.bankEmpty' : 'plugin.learn.mistakesEmpty')}
        </p>
      ) : (
        <div className="ptable__scroll">
          <table className="ptable__table">
            <thead>
              <tr>
                <th>{t('plugin.learn.colPrompt')}</th>
                <th>{t('plugin.learn.colPoint')}</th>
                <th>{t('plugin.learn.colAttempts')}</th>
                <th>{t('plugin.learn.colLastScore')}</th>
                <th>{t('plugin.learn.colWrong')}</th>
                <th>{t('plugin.learn.mistakes')}</th>
                <th aria-label="actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((question) => {
                const bound = question.pointIds.flatMap((id) => {
                  const found = pointById.get(id)
                  return found ? [found] : []
                })
                return (
                  <tr key={question.id}>
                    <td className="ptable__name">{question.prompt}</td>
                    <td className="ptable__muted">
                      {bound.length === 0 ? '—' : bound.map((point) => point.name).join(', ')}
                    </td>
                    <td className="ptable__muted">{question.attempts}</td>
                    <td className="ptable__muted">
                      {question.lastScore === null ? '—' : `${question.lastScore} / 5`}
                    </td>
                    <td className="ptable__muted">{question.wrongCount}</td>
                    <td>
                      <input
                        type="checkbox"
                        checked={pending[question.id] ?? inMistakeBook(question)}
                        aria-label={t('plugin.learn.addToMistakes')}
                        onChange={(event) => {
                          const next = event.target.checked
                          setPending({ ...pending, [question.id]: next })
                          onBookmark(question, next)
                        }}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="rowaction"
                        aria-label={t('plugin.learn.delete')}
                        onClick={() => onDelete(question)}
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
