import { useMemo, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../../i18n'
import { gradeAnswer, type Grade } from './grade.ts'
import { applyAnswer, pickQueue } from './session.ts'
import type { Point, ReviewLog, StoredTopic } from './types.ts'

interface Result {
  point: Point
  answer: string
  grade: Grade
  next: Point
}

/**
 * The review loop: question → answer → grade → next, then a report where the
 * learner decides what goes into the mistake book.
 */
export function ReviewPanel({
  points,
  topics,
  scope,
  limit,
  onFinished,
}: {
  points: Point[]
  topics: StoredTopic[]
  scope: string | null
  limit: number
  onFinished: (updated: Point[], logs: ReviewLog[]) => Promise<void>
}): JSX.Element {
  const t = useT()
  const [queue] = useState(() => pickQueue(points, { scope, limit }))
  const [index, setIndex] = useState(0)
  const [answer, setAnswer] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [results, setResults] = useState<Result[]>([])
  const [bookmarks, setBookmarks] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)

  const topicTitle = useMemo(
    () => new Map(topics.map((topic) => [topic.id, topic.path.join(' / ')])),
    [topics],
  )

  const current = queue[index] ?? null
  const done = index >= queue.length && result === null

  const submit = () => {
    if (!current) return
    const grade = gradeAnswer(answer, current.statement)
    const next = applyAnswer(current, grade.score)
    setResult({ point: current, answer, grade, next })
  }

  const advance = () => {
    if (!result) return
    setResults((list) => [...list, result])
    setResult(null)
    setAnswer('')
    setIndex((value) => value + 1)
  }

  const finish = async () => {
    setSaving(true)
    const updated = results.map((item) => ({
      ...item.next,
      bookmarked: bookmarks[item.point.id] ?? item.next.bookmarked ?? false,
    }))
    const logs: ReviewLog[] = results.map((item) => ({
      pointId: item.point.id,
      at: item.next.lastReviewedAt ?? new Date().toISOString(),
      score: item.grade.score,
      masteryAfter: item.next.mastery,
      feedback: item.grade.feedback,
    }))
    await onFinished(updated, logs)
    setSaving(false)
    setResults([])
    setIndex(0)
  }

  // ---- report ------------------------------------------------------------
  if (done) {
    const average =
      results.length === 0
        ? 0
        : results.reduce((sum, item) => sum + item.grade.score, 0) / results.length
    return (
      <div className="plugin-page">
        <h1>{t('plugin.learn.report')}</h1>
        <p className="plugin-page__lead">
          {t('plugin.learn.reportSummary', {
            n: results.length,
            avg: average.toFixed(1),
          })}
        </p>

        <ul className="report">
          {results.map((item) => (
            <li key={item.point.id} className="report__item">
              <div className="report__head">
                <span className="report__name">{item.point.name}</span>
                <span className="report__score">{item.grade.score} / 5</span>
              </div>
              <p className="report__answer">{item.answer || '—'}</p>
              <p className="report__feedback">{item.grade.feedback}</p>
              <label className="report__bookmark">
                <input
                  type="checkbox"
                  checked={bookmarks[item.point.id] ?? item.point.bookmarked ?? false}
                  onChange={(event) =>
                    setBookmarks({ ...bookmarks, [item.point.id]: event.target.checked })
                  }
                />
                {t('plugin.learn.addToMistakes')}
              </label>
            </li>
          ))}
        </ul>

        <div className="plugin-toolbar">
          <button
            type="button"
            className="plugin-button plugin-button--primary"
            disabled={saving}
            onClick={() => void finish()}
          >
            {t('plugin.learn.saveResults')}
          </button>
        </div>
      </div>
    )
  }

  // ---- question ----------------------------------------------------------
  if (!current) {
    return (
      <div className="plugin-page">
        <h1>{t('plugin.learn.review')}</h1>
        <p className="plugin-page__meta">{t('plugin.learn.nothingToReview')}</p>
      </div>
    )
  }

  return (
    <div className="plugin-page">
      <h1>{t('plugin.learn.review')}</h1>
      <p className="plugin-page__meta">
        {t('plugin.learn.progress', { i: index + 1, n: queue.length })}
        {current.topics.length > 0 && (
          <> · {current.topics.map((id) => topicTitle.get(id) ?? id).join(' · ')}</>
        )}
      </p>

      <div className="question">
        <p className="question__prompt">{t('plugin.learn.questionPrompt', { name: current.name })}</p>

        {result ? (
          <>
            <p className="question__answer">{result.answer || '—'}</p>
            <div className={`grade${result.grade.score >= 4 ? ' is-good' : result.grade.score >= 2 ? ' is-mid' : ' is-bad'}`}>
              <span className="grade__score">{result.grade.score} / 5</span>
              <span className="grade__feedback">{result.grade.feedback}</span>
            </div>
            <div className="plugin-toolbar">
              <button type="button" className="plugin-button plugin-button--primary" onClick={advance}>
                {index + 1 === queue.length ? t('plugin.learn.seeReport') : t('plugin.learn.next')}
              </button>
            </div>
          </>
        ) : (
          <>
            <textarea
              className="plugin-textarea question__input"
              rows={6}
              autoFocus
              placeholder={t('plugin.learn.answerPlaceholder')}
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
            />
            <div className="plugin-toolbar">
              <button
                type="button"
                className="plugin-button plugin-button--primary"
                disabled={answer.trim().length === 0}
                onClick={submit}
              >
                {t('plugin.learn.submit')}
              </button>
              <button
                type="button"
                className="plugin-button"
                onClick={() => {
                  setAnswer('')
                  const grade = gradeAnswer('', current.statement)
                  setResult({
                    point: current,
                    answer: '',
                    grade,
                    next: applyAnswer(current, 0),
                  })
                }}
              >
                {t('plugin.learn.idk')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
