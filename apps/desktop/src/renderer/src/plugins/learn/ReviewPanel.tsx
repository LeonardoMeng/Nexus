import type { WeakPoint } from '../../learner/types.ts'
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
  /** Who produced the score. */
  grader: 'ai' | 'local'
  /** A better reference answer proposed by the model, if any. */
  suggestion: string | null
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
  weak,
  onFinished,
  onAdopt,
}: {
  points: Point[]
  questions: Question[]
  topics: StoredTopic[]
  scope: string | null
  limit: number
  /** Asked first (see pickQuestionQueue). */
  weak: WeakPoint[]
  onFinished: (updatedPoints: Point[], updatedQuestions: Question[], logs: ReviewLog[]) => Promise<void>
  /** Persist an adopted suggestion (the question with a new reference). */
  onAdopt: (question: Question) => Promise<void>
}): JSX.Element {
  const t = useT()
  const [phase, setPhase] = useState<Phase>('start')
  const [queue, setQueue] = useState<Question[]>([])
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [marked, setMarked] = useState<Marked[]>([])
  const [bookmarks, setBookmarks] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [grading, setGrading] = useState(false)
  const [adopted, setAdopted] = useState<Record<string, boolean>>({})

  const pointById = useMemo(() => new Map(points.map((point) => [point.id, point])), [points])
  const topicTitle = useMemo(
    () => new Map(topics.map((topic) => [topic.id, topic.path.join(' / ')])),
    [topics],
  )
  const due = useMemo(
    () => pickQuestionQueue(questions, points, { scope, limit: 999, weak }).length,
    [questions, points, scope, weak],
  )
  const bankEmpty = questions.length === 0

  const begin = () => {
    const picked = pickQuestionQueue(questions, points, { scope, limit, weak })
    setQueue(picked)
    setAnswers({})
    setMarked([])
    setIndex(0)
    setPhase(picked.length > 0 ? 'answering' : 'report')
  }

  /**
   * Grade the paper: the model when it is configured, the local keyword
   * grader otherwise (or when a call fails). Three requests in flight at most.
   */
  const submitPaper = async (): Promise<void> => {
    setGrading(true)
    const results: Marked[] = []

    const gradeOne = async (question: Question): Promise<Marked | null> => {
      const bound = question.pointIds.flatMap((id) => {
        const found = pointById.get(id)
        return found ? [found] : []
      })
      if (bound.length === 0) return null
      const answer = answers[question.id] ?? ''

      let grade = gradeAnswer(answer, question.reference)
      let grader: 'ai' | 'local' = 'local'
      let suggestion: string | null = null
      try {
        const result = await window.api.llm.grade({
          prompt: question.prompt,
          reference: question.reference,
          answer,
        })
        if (result.score !== null) {
          grade = {
            score: result.score,
            coverage: grade.coverage,
            missing: [],
            feedback: result.feedback || grade.feedback,
          }
          grader = 'ai'
          // Only offer a suggestion that actually says something new.
          if (result.revisedReference && result.revisedReference !== question.reference) {
            suggestion = result.revisedReference
          }
        }
      } catch {
        // Keep the local grade; the report labels it.
      }

      return {
        question,
        point: bound[0],
        answer,
        grade,
        next: bound.map((point) => applyAnswer(point, grade.score)),
        grader,
        suggestion,
      }
    }

    for (let index = 0; index < queue.length; index += 3) {
      const batch = await Promise.all(queue.slice(index, index + 3).map(gradeOne))
      for (const item of batch) if (item) results.push(item)
    }

    setMarked(results)
    setGrading(false)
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
                <span className={`graderbadge${item.grader === 'ai' ? ' is-ai' : ''}`}>
                  {item.grader === 'ai' ? 'AI' : t('plugin.learn.localGrade')}
                </span>
              </p>
              {item.suggestion && !adopted[item.question.id] && (
                <div className="suggestion">
                  <p className="suggestion__text">
                    {t('plugin.learn.suggestion')}: {item.suggestion}
                  </p>
                  <div className="plugin-toolbar">
                    <button
                      type="button"
                      className="plugin-button"
                      onClick={() => {
                        if (
                          !window.confirm(
                            t('plugin.learn.adoptConfirm', { prompt: item.question.prompt }),
                          )
                        ) {
                          return
                        }
                        const now = new Date().toISOString()
                        void onAdopt({
                          ...item.question,
                          reference: item.suggestion as string,
                          referenceHistory: [
                            ...(item.question.referenceHistory ?? []),
                            { at: now, value: item.question.reference, source: 'ai' },
                          ],
                        }).then(() => setAdopted({ ...adopted, [item.question.id]: true }))
                      }}
                    >
                      {t('plugin.learn.adopt')}
                    </button>
                  </div>
                </div>
              )}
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
            <button
              type="button"
              className="plugin-button plugin-button--primary"
              disabled={grading}
              onClick={() => void submitPaper()}
            >
              {grading ? t('plugin.learn.grading') : t('plugin.learn.submitPaper')}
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
