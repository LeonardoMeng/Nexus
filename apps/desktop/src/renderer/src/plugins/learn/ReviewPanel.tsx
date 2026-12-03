import { useMemo, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../../i18n'
import { gradeAnswer, type Grade } from './grade.ts'
import { applyAnswer } from './session.ts'
import { pickQuestionQueue } from './questions.ts'
import type { Point, Question, ReviewLog, StoredTopic } from './types.ts'

interface Marked {
  question: Question
  /** The first bound point, used for display. */
  point: Point
  answer: string
  grade: Grade
  /** Every bound point, already scored. */
  next: Point[]
}

type Phase = 'start' | 'answering' | 'report'

/**
 * One practice session: choose a scope, answer every question without seeing
 * scores (an exam, not a drill), submit, then review the marked paper.
 */
export function ReviewPanel({
  points,
  questions,
  topics,
  scope,
  limit,
  onFinished,
}: {
  points: Point[]
  questions: Question[]
  topics: StoredTopic[]
  scope: string | null
  limit: number
  onFinished: (updatedPoints: Point[], updatedQuestions: Question[], logs: ReviewLog[]) => Promise<void>
}): JSX.Element {
  const t = useT()
  const [phase, setPhase] = useState<Phase>('start')
  const [queue, setQueue] = useState<Question[]>([])
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [marked, setMarked] = useState<Marked[]>([])
  const [bookmarks, setBookmarks] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)

  const pointById = useMemo(() => new Map(points.map((point) => [point.id, point])), [points])
  const topicTitle = useMemo(
    () => new Map(topics.map((topic) => [topic.id, topic.path.join(' / ')])),
    [topics],
  )
  const due = useMemo(
    () => pickQuestionQueue(questions, points, { scope, limit: 999 }).length,
    [questions, points, scope],
  )
  const bankEmpty = questions.length === 0

  const begin = () => {
    const picked = pickQuestionQueue(questions, points, { scope, limit })
    setQueue(picked)
    setAnswers({})
    setMarked([])
    setIndex(0)
    setPhase(picked.length > 0 ? 'answering' : 'report')
  }

  const submitPaper = () => {
    const results: Marked[] = []
    for (const question of queue) {
      const bound = question.pointIds.flatMap((id) => {
        const found = pointById.get(id)
        return found ? [found] : []
      })
      if (bound.length === 0) continue
      const answer = answers[question.id] ?? ''
      const grade = gradeAnswer(answer, question.reference)
      // One answer, several points: each of them learns the same score.
      results.push({
        question,
        point: bound[0],
        answer,
        grade,
        next: bound.map((point) => applyAnswer(point, grade.score)),
      })
    }
    setMarked(results)
    setPhase('report')
  }

  const save = async () => {
    setSaving(true)
    const updatedPoints = marked.flatMap((item) => item.next.map((point) => ({ ...point })))
    const updatedQuestions = marked.map((item) => ({
      ...item.question,
      attempts: item.question.attempts + 1,
      lastScore: item.grade.score,
      wrongCount: item.question.wrongCount + (item.grade.score < 3 ? 1 : 0),
      bookmarked: bookmarks[item.question.id] ?? item.question.bookmarked,
    }))
    const logs: ReviewLog[] = marked.map((item) => ({
      pointId: item.point.id,
      questionId: item.question.id,
      at: new Date().toISOString(),
      score: item.grade.score,
      masteryAfter: item.next[0]?.mastery ?? 0,
      feedback: item.grade.feedback,
    }))
    await onFinished(updatedPoints, updatedQuestions, logs)
    setSaving(false)
    setPhase('start')
  }

  // ---- start card ---------------------------------------------------------
  if (phase === 'start') {
    return (
      <div className="plugin-page">
        <h1>{t('plugin.learn.practice')}</h1>
        <p className="plugin-page__lead">{t('plugin.learn.practiceLead')}</p>
        {bankEmpty && <p className="plugin-page__meta">{t('plugin.learn.bankEmptyHint')}</p>}
        <div className="startcard">
          <div className="startcard__stat">
            <span className="startcard__value">{due}</span>
            <span className="startcard__label">{t('plugin.learn.dueQuestions')}</span>
          </div>
          <div className="startcard__stat">
            <span className="startcard__value">{scope ? t('plugin.learn.scoped') : t('plugin.learn.allScopes')}</span>
            <span className="startcard__label">{t('plugin.learn.scopeLabel')}</span>
          </div>
          <button
            type="button"
            className="plugin-button plugin-button--primary startcard__action"
            disabled={due === 0}
            onClick={begin}
          >
            {t('plugin.learn.startReview')}
          </button>
        </div>
        <p className="plugin-page__meta">{t('plugin.learn.examHint')}</p>
      </div>
    )
  }

  // ---- report -------------------------------------------------------------
  if (phase === 'report') {
    const average =
      marked.length === 0
        ? 0
        : marked.reduce((sum, item) => sum + item.grade.score, 0) / marked.length
    return (
      <div className="plugin-page">
        <h1>{t('plugin.learn.report')}</h1>
        <p className="plugin-page__lead">
          {marked.length === 0
            ? t('plugin.learn.nothingToReview')
            : t('plugin.learn.reportSummary', { n: marked.length, avg: average.toFixed(1) })}
        </p>

        <ul className="report">
          {marked.map((item) => (
            <li key={item.question.id} className="report__item">
              <div className="report__head">
                <span className="report__name">{item.question.prompt}</span>
                <span className="report__score">{item.grade.score} / 5</span>
              </div>
              <p className="report__answer">{item.answer || '—'}</p>
              <p className="report__feedback">{item.grade.feedback}</p>
              <p className="report__reference">
                {t('plugin.learn.reference')}: {item.question.reference}
              </p>
              <label className="report__bookmark">
                <input
                  type="checkbox"
                  checked={bookmarks[item.question.id] ?? item.question.bookmarked}
                  onChange={(event) =>
                    setBookmarks({ ...bookmarks, [item.question.id]: event.target.checked })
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
            disabled={saving || marked.length === 0}
            onClick={() => void save()}
          >
            {t('plugin.learn.saveResults')}
          </button>
          <button type="button" className="plugin-button" onClick={() => setPhase('start')}>
            {t('plugin.learn.cancel')}
          </button>
        </div>
      </div>
    )
  }

  // ---- answering ----------------------------------------------------------
  const current = queue[index]
  const currentPoints = (current?.pointIds ?? []).flatMap((id) => {
    const found = pointById.get(id)
    return found ? [found] : []
  })
  const point = currentPoints[0]
  const last = index === queue.length - 1

  return (
    <div className="plugin-page">
      <p className="plugin-page__meta">
        {t('plugin.learn.progress', { i: index + 1, n: queue.length })}
        {point && point.topics.length > 0 && (
          <> · {point.topics.map((id) => topicTitle.get(id) ?? id).join(' · ')}</>
        )}
      </p>

      <div className="question">
        <p className="question__prompt">{current.prompt}</p>
        <textarea
          className="plugin-textarea question__input"
          rows={6}
          autoFocus
          key={current.id}
          placeholder={t('plugin.learn.answerPlaceholder')}
          value={answers[current.id] ?? ''}
          onChange={(event) => setAnswers({ ...answers, [current.id]: event.target.value })}
        />
        <div className="plugin-toolbar">
          <button
            type="button"
            className="plugin-button"
            disabled={index === 0}
            onClick={() => setIndex(index - 1)}
          >
            {t('plugin.learn.previous')}
          </button>
          {last ? (
            <button type="button" className="plugin-button plugin-button--primary" onClick={submitPaper}>
              {t('plugin.learn.submitPaper')}
            </button>
          ) : (
            <button
              type="button"
              className="plugin-button plugin-button--primary"
              onClick={() => setIndex(index + 1)}
            >
              {t('plugin.learn.next')}
            </button>
          )}
          <span className="plugin-count">
            {t('plugin.learn.answered', {
              n: Object.values(answers).filter((value) => value.trim()).length,
              total: queue.length,
            })}
          </span>
        </div>
      </div>
    </div>
  )
}
