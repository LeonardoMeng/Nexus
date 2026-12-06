import { useEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import { findPage } from '@nl/core'
import { useApp } from '../store'
import { useT } from '../i18n'
import { buildSystem, EXTRA_SHARE } from '../agent/context.ts'
import { runTurn } from '../agent/loop.ts'
import { harness } from '../agent/registry.ts'
import { useChat } from '../agent/chatState.ts'
import type { ChatEntry, Conversation } from '../../../shared/agent.ts'
import { ChatSettings } from './ChatSettings'
import { MemoryView } from './MemoryView'
import { KnowledgeView } from '../knowledge/KnowledgeView'
import { ChatStart } from './ChatStart'
import { renderChatMarkdown } from '../agent/markdown.ts'

/**
 * Chat: the harness's own surface. A conversation is its own short-term
 * memory, usually about one note; the agent comes from a plugin and can use
 * the host's tools and every plugin's tools.
 */
export function ChatView(): JSX.Element {
  const t = useT()
  const view = useChat((state) => state.view)
  const current = useChat((state) => state.current)
  const budget = useChat((state) => state.budget)
  const update = useChat((state) => state.update)
  const newChat = useChat((state) => state.newChat)
  const locale = useApp((state) => state.locale)
  const pages = useApp((state) => state.pages)
  const { agents, tools, contexts, memory } = useMemo(() => harness(), [])
  const [draft, setDraft] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const logRef = useRef<HTMLDivElement>(null)

  // Opening Chat with nothing on screen shows the start page (no note chosen yet).
  useEffect(() => {
    if (view !== 'chat' || current) return
    newChat(null, t('chat.untitled'), agents[0]?.id ?? '')
  }, [view, current, agents, newChat, t])

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight })
  }, [current?.entries.length])

  if (view === 'settings') return <ChatSettings />
  if (view === 'memory' || view === 'points' || view === 'topics')
    return (
      <main className="main">
        <div className="main-body plugin-body">
          <div className="plugin-scroll">
            {view === 'memory' ? <MemoryView /> : <KnowledgeView page={view} />}
          </div>
        </div>
      </main>
    )
  if (!current) return <main className="main" />

  const agent = agents.find((entry) => entry.id === current.agentId) ?? agents[0] ?? null
  const fresh = current.entries.length === 0
  const busy = busyId === current.id
  const pageTitle = current.pageRel ? findPage(pages, current.pageRel)?.title ?? current.pageRel : null

  const openNote = (): void => {
    if (!current.pageRel) return
    useApp.getState().setNavSection('home')
    void useApp.getState().openPage(current.pageRel)
  }

  const send = async (): Promise<void> => {
    const text = draft.trim()
    if (!text || busyId || !agent) return
    const base: Conversation = current
    setDraft('')
    setBusyId(base.id)

    let entries: ChatEntry[] = [...base.entries, { type: 'user', text }]
    const title = !base.pageRel && base.entries.length === 0 ? text.slice(0, 40) : base.title
    const stamp = () => new Date().toISOString()
    await update({ ...base, title, entries, updatedAt: stamp() })

    try {
      const page = base.pageRel ? await window.api.pages.read(base.pageRel) : null
      // The agent's plugin may add context of its own (Learn: what the tutor remembers).
      // What the harness remembers about the learner, then whatever the agent's plugin adds;
      // together within a tenth of the budget.
      const input = {
        agentId: agent.id,
        pageRel: base.pageRel,
        userText: text,
        maxChars: Math.floor(budget.maxContextChars * EXTRA_SHARE),
      }
      const provider = contexts.get(agent.pluginId)
      const remembered = await memory(input).catch(() => '')
      const added = provider
        ? await provider({ ...input, maxChars: Math.max(0, input.maxChars - remembered.length) }).catch(() => '')
        : ''
      const extra = [remembered, added].filter(Boolean).join('\n\n')
      const system = buildSystem({
        skill: agent.skill,
        extra,
        page: page ? { relPath: base.pageRel as string, title: page.title, markdown: page.markdown } : null,
        language: locale === 'zh' ? 'zh' : 'en',
        budget,
      })
      const result = await runTurn({
        system,
        history: base.history,
        userText: text,
        tools,
        budget,
        chat: (request) => window.api.llm.chat(request),
        onEvent: (event) => {
          entries = [...entries, event]
          const shown = useChat.getState().current
          if (shown?.id === base.id) useChat.setState({ current: { ...shown, entries } })
        },
      })
      await update({ ...base, title, entries, history: result.history, updatedAt: stamp() })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      entries = [...entries, { type: 'error', message }]
      await update({ ...base, title, entries, updatedAt: stamp() })
    } finally {
      setBusyId(null)
    }
  }

  if (fresh)
    return (
      <main className="main">
        <div className="main-body plugin-body">
          <div className="plugin-scroll chatstart__scroll">
            <ChatStart
              current={current}
              agents={agents}
              agent={agent}
              draft={draft}
              setDraft={setDraft}
              onSend={() => void send()}
              busy={!!busyId}
            />
          </div>
        </div>
      </main>
    )

  return (
    <main className="main">
      <div className="main-body plugin-body">
        <div className="plugin-scroll">
          <div className="plugin-page chatview">
            <h1>{current.title}</h1>
            <div className="chatview__meta">
              {pageTitle && (
                <button type="button" className="chatview__page" onClick={openNote}>
                  📄 {pageTitle}
                </button>
              )}
              {agent && <span className="plugin-page__meta">{t('chat.withAgent', { name: t(agent.titleKey) })}</span>}
            </div>

            {!agent && <p className="plugin-page__meta">{t('chat.noAgents')}</p>}

            <div className="chatview__log" ref={logRef}>
              {current.entries.map((entry, index) => {
                if (entry.type === 'user') {
                  return (
                    <div key={index} className="chatview__msg chatview__msg--user">
                      {entry.text}
                    </div>
                  )
                }
                if (entry.type === 'assistant') {
                  return (
                    <div
                      key={index}
                      className="chatview__msg chatview__msg--assistant chatmd"
                      // Escaped and link-filtered in renderChatMarkdown.
                      dangerouslySetInnerHTML={{ __html: renderChatMarkdown(entry.text) }}
                    />
                  )
                }
                if (entry.type === 'tool') {
                  return (
                    <details key={index} className={`chatview__tool${entry.ok ? '' : ' is-failed'}`}>
                      <summary>
                        {t('chat.tool', { name: entry.call.name })}{' '}
                        <code>{JSON.stringify(entry.call.input)}</code>
                      </summary>
                      <pre>{entry.result}</pre>
                    </details>
                  )
                }
                return (
                  <div key={index} className="chatview__notice">
                    {entry.type === 'error' && entry.message === 'no key' ? t('chat.noKey') : entry.message}
                  </div>
                )
              })}
              {busy && <div className="chatview__notice">{t('chat.thinking')}</div>}
            </div>

            <div className="chatview__composer">
              <textarea
                className="plugin-input"
                rows={3}
                value={draft}
                placeholder={t('chat.placeholder')}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                    event.preventDefault()
                    void send()
                  }
                }}
              />
              <button
                type="button"
                className="plugin-button plugin-button--primary"
                onClick={() => void send()}
                disabled={!!busyId || !draft.trim() || !agent}
              >
                {t('chat.send')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
