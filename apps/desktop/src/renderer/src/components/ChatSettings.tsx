import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../i18n'
import { LearnerSection } from './LearnerSection'
import { useChat } from '../agent/chatState.ts'
import { DEFAULT_BUDGET, type AgentBudget } from '../agent/types.ts'

type Provider = 'deepseek' | 'openai' | 'anthropic' | 'google'

const DEFAULT_MODELS: Record<Provider, string> = {
  deepseek: 'deepseek-chat',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  google: 'gemini-2.0-flash',
}

const BUDGET_FIELDS = [
  { key: 'maxToolCallsPerTurn', label: 'chat.budgetToolCalls', min: 1, max: 50 },
  { key: 'maxContextChars', label: 'chat.budgetContext', min: 2000, max: 400000 },
  { key: 'maxTurnsPerSession', label: 'chat.budgetTurns', min: 1, max: 500 },
] as const

/**
 * The harness's own settings: the model every agent in Chat uses, and the
 * budget for each conversation. Saved on this machine in
 * `~/.nexus/agent/config.json`. Plugins keep settings of their own.
 */
export function ChatSettings(): JSX.Element {
  const t = useT()
  const refresh = useChat((state) => state.refresh)
  const [config, setConfig] = useState<{ hasKey: boolean; path: string } | null>(null)
  const [provider, setProvider] = useState<Provider>('deepseek')
  const [model, setModel] = useState(DEFAULT_MODELS.deepseek)
  const [apiKey, setApiKey] = useState('')
  const [budget, setBudget] = useState<AgentBudget>({ ...DEFAULT_BUDGET })
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    void window.api.llm.config('agent').then((loaded) => {
      setConfig({ hasKey: loaded.hasKey, path: loaded.path })
      setProvider(loaded.provider)
      setModel(loaded.model)
      setBudget(loaded.budget)
    })
  }, [])

  const save = async (): Promise<void> => {
    const next = await window.api.llm.save('agent', {
      provider,
      model,
      budget,
      ...(apiKey ? { apiKey } : {}),
    })
    setConfig({ hasKey: next.hasKey, path: config?.path ?? '' })
    setBudget(next.budget)
    setApiKey('')
    setSaved(true)
    await refresh()
  }

  return (
    <main className="main">
      <div className="main-body plugin-body">
        <div className="plugin-scroll">
          <div className="plugin-page">
            <h1>{t('chat.settings')}</h1>
            <p className="plugin-page__lead">{t('chat.settingsLead')}</p>

            <section className="plugin-import">
              <h2 className="plugin-subtitle">{t('chat.model')}</h2>
              <p className="plugin-page__meta">
                {config?.hasKey ? t('chat.keyReady') : t('chat.keyMissing')}
              </p>
              <div className="formfield">
                <span className="formfield__label">{t('chat.provider')}</span>
                <select
                  className="plugin-select"
                  value={provider}
                  onChange={(event) => {
                    // A model name from one provider would 404 on another.
                    const next = event.target.value as Provider
                    setProvider(next)
                    setModel(DEFAULT_MODELS[next])
                    setSaved(false)
                  }}
                >
                  {(Object.keys(DEFAULT_MODELS) as Provider[]).map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="formfield">
                <span className="formfield__label">{t('chat.modelName')}</span>
                <input
                  className="plugin-input"
                  value={model}
                  onChange={(event) => {
                    setModel(event.target.value)
                    setSaved(false)
                  }}
                />
              </div>
              <div className="formfield">
                <span className="formfield__label">{t('chat.apiKey')}</span>
                <input
                  className="plugin-input"
                  type="password"
                  placeholder={config?.hasKey ? t('chat.keySaved') : ''}
                  value={apiKey}
                  onChange={(event) => {
                    setApiKey(event.target.value)
                    setSaved(false)
                  }}
                />
              </div>
            </section>

            <section className="plugin-import">
              <h2 className="plugin-subtitle">{t('chat.budget')}</h2>
              <p className="plugin-page__meta">{t('chat.budgetLead')}</p>
              {BUDGET_FIELDS.map((field) => (
                <div className="formfield" key={field.key}>
                  <span className="formfield__label">{t(field.label)}</span>
                  <input
                    className="plugin-input"
                    type="number"
                    min={field.min}
                    max={field.max}
                    value={budget[field.key]}
                    onChange={(event) => {
                      setBudget({ ...budget, [field.key]: Number(event.target.value) })
                      setSaved(false)
                    }}
                  />
                </div>
              ))}
            </section>

            <div className="plugin-toolbar">
              <button type="button" className="plugin-button plugin-button--primary" onClick={() => void save()}>
                {t('chat.save')}
              </button>
              {saved && <span className="plugin-page__meta">{t('chat.saved')}</span>}
            </div>
            <p className="plugin-page__meta">{config?.path}</p>
            <LearnerSection />
          </div>
        </div>
      </div>
    </main>
  )
}
