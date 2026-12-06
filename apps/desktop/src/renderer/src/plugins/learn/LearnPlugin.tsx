import { useState } from 'react'
import { useApp } from '../../store'
import type { JSX } from 'react'
import { useT } from '../../i18n'
import type { PluginHostApi } from '../types'
import { useLearn } from './useLearn.ts'
import { PointsTable } from './PointsTable'
import { TopicsPanel } from './TopicsPanel'
import { PointDialog, QuestionDialog, QuestionImportDialog, TopicDialog } from './Dialogs'
import { ReviewPanel } from './ReviewPanel'
import { QuestionsPanel } from './QuestionsPanel'
import { DashboardPanel } from './DashboardPanel'
import { ImportDialog } from './ImportDialog'

export function LearnPlugin({ api, screen }: { api: PluginHostApi; screen: string }): JSX.Element {
  const t = useT()
  const {
    store,
    points,
    questions,
    logs,
    topics,
    storedTopics,
    settings,
    user,
    others,
    hasOwnProgress,
    reload,
  } = useLearn(api)
  const setScreen = useApp((state) => state.setPluginScreen)
  const [practiceTopicId, setPracticeTopicId] = useState<string | null>(null)
  // Learn's own model settings (grading); independent of the harness's.
  const [llm, setLlm] = useState<{ provider: string; model: string; hasKey: boolean; path: string } | null>(null)
  const [llmDraft, setLlmDraft] = useState({ provider: 'deepseek', model: 'deepseek-chat', apiKey: '' })
  const [llmSaved, setLlmSaved] = useState(false)
  const [pointDialog, setPointDialog] = useState(false)
  const [topicDialog, setTopicDialog] = useState(false)
  const [questionDialog, setQuestionDialog] = useState(false)
  const [questionImport, setQuestionImport] = useState(false)
  const [importOpen, setImportOpen] = useState(false)

  if (screen === 'points') {
    return (
      <div className="plugin-page">
        <h1>{t('plugin.learn.points')}</h1>
        <p className="plugin-page__lead">{t('plugin.learn.pointsLead')}</p>
        <PointsTable
          points={points}
          topics={topics}
          onImport={() => setImportOpen(true)}
          onNew={() => setPointDialog(true)}
          onDelete={(point) => {
            if (!window.confirm(t('plugin.learn.confirmDeletePoint', { name: point.name }))) return
            void store.remove(point.id).then(reload)
          }}
        />
        {pointDialog && (
          <PointDialog
            topics={storedTopics}
            onClose={() => setPointDialog(false)}
            onSave={async (point) => {
              await store.upsert([point])
              await reload()
            }}
          />
        )}
        {importOpen && (
          <ImportDialog
            existing={points}
            existingTopics={storedTopics}
            onClose={() => setImportOpen(false)}
            onConfirm={async (nextPoints, nextTopics) => {
              if (nextTopics.length > 0) await store.upsertTopics(nextTopics)
              if (nextPoints.length > 0) await store.upsert(nextPoints)
              await reload()
            }}
          />
        )}
      </div>
    )
  }

  if (screen === 'dashboard') {
    // Someone else's progress is here and you have none: offer to take it over.
    const notice =
      !hasOwnProgress && others.length > 0 ? (
        <div className="plugin-notice">
          <span>
            {t('learner.inheritNotice', { names: others.map((other) => other.name).join(', ') })}
          </span>
          <button type="button" className="plugin-button" onClick={() => api.ui.open('learner-settings')}>
            {t('learner.inheritGo')}
          </button>
        </div>
      ) : null
    return <DashboardPanel points={points} topics={storedTopics} logs={logs} notice={notice} />
  }

  if (screen === 'topics') {
    return (
      <>
      <TopicsPanel
        topics={storedTopics}
        points={points}
        onNew={() => setTopicDialog(true)}
        onDelete={(topic) => {
          const name = topic.path.at(-1) ?? topic.key
          const hasChildren = storedTopics.some((other) => other.key.startsWith(`${topic.key}/`))
          if (hasChildren) {
            window.alert(t('plugin.learn.hasChildren'))
            return
          }
          if (!window.confirm(t('plugin.learn.confirmDeleteTopic', { name }))) return
          void store.removeTopic(topic.key).then(reload)
        }}
        onPractice={(key) => {
          setPracticeTopicId(storedTopics.find((topic) => topic.key === key)?.id ?? null)
          setScreen('practice')
        }}
        onImport={async (nextPoints, nextTopics) => {
          if (nextTopics.length > 0) await store.upsertTopics(nextTopics)
          if (nextPoints.length > 0) await store.upsert(nextPoints)
          await reload()
        }}
      />
      {topicDialog && (
        <TopicDialog
          topics={storedTopics}
          onClose={() => setTopicDialog(false)}
          onSave={async (topic) => {
            await store.upsertTopics([topic])
            await reload()
          }}
        />
      )}
      </>
    )
  }

  if (screen === 'settings') {
    if (!llm) {
      void window.api.llm.config('learn').then((config) => {
        setLlm(config)
        setLlmDraft({ provider: config.provider, model: config.model, apiKey: '' })
      })
    }

    return (
      <div className="plugin-page">
        <h1>{t('plugin.learn.settings')}</h1>
        <p className="plugin-page__lead">{t('plugin.learn.settingsLead')}</p>
        <dl className="plugin-facts">
          <div>
            <dt>{t('plugin.learn.topics')}</dt>
            <dd>{topics.length}</dd>
          </div>
          <div>
            <dt>{t('plugin.learn.pointsCount')}</dt>
            <dd>{points.length}</dd>
          </div>
          <div>
            <dt>{t('plugin.learn.backend')}</dt>
            <dd>{store.kind}</dd>
          </div>
        </dl>

        <section className="plugin-import">
          <h2 className="plugin-subtitle">{t('plugin.learn.llm')}</h2>
          <p className="plugin-page__meta">
            {llm?.hasKey ? t('plugin.learn.llmReady') : t('plugin.learn.llmMissing')}
          </p>

          <div className="formfield">
            <span className="formfield__label">{t('plugin.learn.provider')}</span>
            <select
              className="plugin-select"
              value={llmDraft.provider}
              onChange={(event) => {
                // Switching provider picks that provider's default model; the
                // old name would 404 on the new endpoint.
                const provider = event.target.value
                const defaults: Record<string, string> = {
                  deepseek: 'deepseek-chat',
                  openai: 'gpt-4o-mini',
                  anthropic: 'claude-3-5-haiku-latest',
                  google: 'gemini-2.0-flash',
                }
                setLlmDraft({
                  ...llmDraft,
                  provider,
                  model: defaults[provider] ?? llmDraft.model,
                })
              }}
            >
              {['deepseek', 'openai', 'anthropic', 'google'].map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div className="formfield">
            <span className="formfield__label">{t('plugin.learn.model')}</span>
            <input
              className="plugin-input"
              value={llmDraft.model}
              onChange={(event) => setLlmDraft({ ...llmDraft, model: event.target.value })}
            />
          </div>

          <div className="formfield">
            <span className="formfield__label">{t('plugin.learn.apiKey')}</span>
            <input
              className="plugin-input"
              type="password"
              placeholder={llm?.hasKey ? t('plugin.learn.keySaved') : ''}
              value={llmDraft.apiKey}
              onChange={(event) => setLlmDraft({ ...llmDraft, apiKey: event.target.value })}
            />
          </div>

          <div className="plugin-toolbar">
            <button
              type="button"
              className="plugin-button plugin-button--primary"
              onClick={() => {
                void window.api
                  .llm.save('learn', {
                    provider: llmDraft.provider as 'deepseek',
                    model: llmDraft.model,
                    ...(llmDraft.apiKey ? { apiKey: llmDraft.apiKey } : {}),
                  })
                  .then((config) => {
                    setLlm({ ...config, path: llm?.path ?? '' })
                    setLlmDraft({ ...llmDraft, apiKey: '' })
                    setLlmSaved(true)
                  })
              }}
            >
              {t('plugin.learn.save')}
            </button>
            {llmSaved && <span className="plugin-page__meta">{t('plugin.learn.saved')}</span>}
          </div>

          <p className="plugin-page__meta">{llm?.path}</p>
        </section>

        <section className="plugin-import">
          <h2 className="plugin-subtitle">{t('learner.records')}</h2>
          <p className="plugin-page__meta">{t('plugin.learn.recordsMoved', { name: user?.name ?? '' })}</p>
          <div className="plugin-toolbar">
            <button type="button" className="plugin-button" onClick={() => api.ui.open('learner-settings')}>
              {t('plugin.learn.openRecords')}
            </button>
            <button type="button" className="plugin-button" onClick={() => api.ui.open('memory')}>
              {t('chat.memory')}
            </button>
          </div>
        </section>
      </div>
    )
  }

  if (screen === 'bank' || screen === 'mistakes') {
    return (
      <>
      <QuestionsPanel
        mode={screen === 'bank' ? 'bank' : 'mistakes'}
        questions={questions}
        points={points}
        onBookmark={(question, bookmarked) => {
          void store
            .upsertQuestions([{ ...question, bookmarked }])
            .then(reload)
        }}
        onDelete={(question) => {
          if (!window.confirm(t('plugin.learn.confirmDeleteQuestion', { prompt: question.prompt })))
            return
          void store.removeQuestion(question.id).then(reload)
        }}
        onPractice={() => {
          setPracticeTopicId(null)
          setScreen('practice')
        }}
        onNew={() => setQuestionDialog(true)}
        onImport={() => setQuestionImport(true)}
      />
      {questionImport && (
        <QuestionImportDialog
          points={points}
          existing={questions}
          onClose={() => setQuestionImport(false)}
          onImport={async (imported) => {
            await store.upsertQuestions(imported)
            await reload()
          }}
        />
      )}
      {questionDialog && (
        <QuestionDialog
          points={points}
          onClose={() => setQuestionDialog(false)}
          onSave={async (question) => {
            await store.upsertQuestions([question])
            await reload()
          }}
        />
      )}
      </>
    )
  }

  return (
    <ReviewPanel
      points={points}
      questions={questions}
      topics={storedTopics}
      scope={practiceTopicId}
      limit={settings?.dailyLimit ?? 20}
      onFinished={async (updatedPoints, updatedQuestions, logs) => {
        if (updatedPoints.length > 0) await store.upsert(updatedPoints)
        if (updatedQuestions.length > 0) await store.upsertQuestions(updatedQuestions)
        for (const entry of logs) await store.log(entry)
        await reload()
      }}
      onAdopt={async (question) => {
        await store.upsertQuestions([question])
        await reload()
      }}
    />

  )
}
