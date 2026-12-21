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
import { addToNote, saveAsNote, showNote } from '../agent/notes.ts'
import { ProposalCard } from './ProposalCard'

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
  const [kept, setKept] = useState<{ index: number; relPath: string } | null>(null)
  useEffect(() => setKept(null), [current?.id])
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

  /** Keep an answer: add it to the conversation's note, or make a new note of it. */
  const keep = async (index: number, text: string, how: 'append' | 'new'): Promise<void> => {
    try {
      const relPath =
        how === 'append' && current.pageRel
          ? (await addToNote(current.pageRel, text), current.pageRel)
          : await saveAsNote(current.title, text)
      setKept({ index, relPath })
    } catch (error) {
      window.alert(error instanceof Error ? error.message : String(error))
    }
  }

  /** Accept or dismiss a suggestion; accepting runs it. The agent hears about it with the next message. */
  const decide = async (index: number, decision: 'accepted' | 'dismissed'): Promise<void> => {
    const entry = current.entries[index]
    if (entry?.type !== 'tool') return
    const tool = tools.find((candidate) => candidate.name === entry.call.name)
    if (decision === 'accepted') await tool?.proposal?.accept(entry.call.input)
    const entries = current.entries.map((item, at) => (at === index ? { ...entry, decision } : item))
    await update({ ...current, entries, updatedAt: new Date().toISOString() })
  }

  /** One message and the agent's answer, on `base`; returns the conversation after it. */
  const ask = async (base: Conversation, text: string): Promise<Conversation> => {
    const agent = agents.find((entry) => entry.id === base.agentId) ?? agents[0]
    if (!agent) return base

    // Suggestions decided since the last message: tell the agent, once.
    const decided = base.entries.filter(
      (entry): entry is Extract<ChatEntry, { type: 'tool' }> =>
        entry.type === 'tool' && !!entry.decision && !entry.told,
    )
    const told = decided
      .map((entry) => `[${entry.decision === 'accepted' ? 'Accepted' : 'Dismissed'}: ${entry.call.name} ${JSON.stringify(entry.call.input).slice(0, 200)}]`)
      .join('\n')
    const modelText = told ? `${told}\n\n${text}` : text

    let entries: ChatEntry[] = [
      ...base.entries.map((entry) => (decided.includes(entry as never) ? { ...entry, told: true } : entry)),
      { type: 'user', text },
    ]
    const title = !base.pageRel && base.entries.length === 0 && base.title === t('chat.untitled') ? text.slice(0, 40) : base.title
    const stamp = () => new Date().toISOString()
    await update({ ...base, title, entries, updatedAt: stamp() })

    let done: Conversation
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
        userText: modelText,
        tools,
        budget,
        chat: (request) => window.api.llm.chat(request),
        onEvent: (event) => {
          entries = [...entries, event]
          const shown = useChat.getState().current
          if (shown?.id === base.id) useChat.setState({ current: { ...shown, entries } })
        },
      })
      done = { ...base, title, entries, history: result.history, updatedAt: stamp() }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      entries = [...entries, { type: 'error', message }]
      done = { ...base, title, entries, updatedAt: stamp() }
    }
    await update(done)
    return done
  }

  const send = async (): Promise<void> => {
    const text = draft.trim()
    if (!text || busyId || !agent) return
    setDraft('')
    setBusyId(current.id)
    try {
      await ask(current, text)
    } finally {
      setBusyId(null)
    }
  }

  /**
   * Ask this conversation's questions again, in a new conversation, with the
   * current instructions, tools and memory: to see how the tutor answers now.
   */
  const replay = async (): Promise<void> => {
    const questions = current.entries.flatMap((entry) => (entry.type === 'user' ? [entry.text] : []))
    if (busyId || questions.length === 0) return
    if (!window.confirm(t('chat.replayConfirm', { n: questions.length }))) return
    const now = new Date().toISOString()
    let copy: Conversation = {
      ...current,
      id: crypto.randomUUID(),
      title: t('chat.replayTitle', { title: current.title }),
      createdAt: now,
      updatedAt: now,
      history: [],
      entries: [],
    }
    useChat.setState({ current: copy, view: 'chat' })
    setBusyId(copy.id)
    try {
      for (const text of questions) copy = await ask(copy, text)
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
              <button
                type="button"
                className="chatview__replay"
                disabled={!!busyId}
                title={t('chat.replayHint')}
                onClick={() => void replay()}
              >
                {t('chat.replay')}
              </button>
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
                    <div key={index} className="chatview__reply">
                      <div
                        className="chatview__msg chatview__msg--assistant chatmd"
                        // Escaped and link-filtered in renderChatMarkdown.
                        dangerouslySetInnerHTML={{ __html: renderChatMarkdown(entry.text) }}
                      />
                      <div className="chatview__actions">
                        {current.pageRel && (
                          <button type="button" onClick={() => void keep(index, entry.text, 'append')}>
                            {t('chat.addToNote')}
                          </button>
                        )}
                        <button type="button" onClick={() => void keep(index, entry.text, 'new')}>
                          {t('chat.saveAsNote')}
                        </button>
                        {kept?.index === index && (
                          <button type="button" className="is-done" onClick={() => showNote(kept.relPath)}>
                            {t('chat.savedOpen')}
                          </button>
                        )}
                      </div>
                    </div>
                  )
                }
                if (entry.type === 'tool') {
                  const tool = tools.find((candidate) => candidate.name === entry.call.name)
                  if (tool?.proposal && entry.ok)
                    return (
                      <ProposalCard
                        key={index}
                        tool={tool}
                        input={entry.call.input}
                        decision={entry.decision}
                        onDecide={(decision) => decide(index, decision)}
                      />
                    )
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
