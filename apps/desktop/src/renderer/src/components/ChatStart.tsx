import { useEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import { findPage } from '@nl/core'
import { useT } from '../i18n'
import { useApp } from '../store'
import { useChat } from '../agent/chatState.ts'
import type { Conversation } from '../../../shared/agent.ts'
import type { AgentProfile } from '../agent/registry.ts'
import { PageGlyphIcon, PlusIcon, SearchIcon } from './Icons'

type PageLike = { relPath: string; title: string; children?: PageLike[] }

/**
 * A new conversation, before the first message: one question in the middle of
 * the page and one box to answer it. A note is optional — pick one to talk
 * about it, or just ask about something new.
 */
export function ChatStart({
  current,
  agents,
  agent,
  draft,
  setDraft,
  onSend,
  busy,
}: {
  current: Conversation
  agents: AgentProfile[]
  agent: AgentProfile | null
  draft: string
  setDraft: (value: string) => void
  onSend: () => void
  busy: boolean
}): JSX.Element {
  const t = useT()
  const pages = useApp((state) => state.pages)
  const activeRel = useApp((state) => state.activeRel)
  const [picking, setPicking] = useState(false)
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const pickerRef = useRef<HTMLDivElement>(null)

  const all = useMemo(() => flatten(pages), [pages])
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const list = needle ? all.filter((page) => page.title.toLowerCase().includes(needle)) : all
    return list.slice(0, 30)
  }, [all, query])

  const pageTitle = current.pageRel ? findPage(pages, current.pageRel)?.title ?? current.pageRel : null
  const lastNote =
    activeRel && activeRel !== current.pageRel ? findPage(pages, activeRel)?.title ?? null : null

  useEffect(() => {
    inputRef.current?.focus()
  }, [current.id])

  // Close the note picker on a click outside it.
  useEffect(() => {
    if (!picking) return
    const close = (event: MouseEvent): void => {
      if (!pickerRef.current?.contains(event.target as Node)) setPicking(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [picking])

  const choose = (pageRel: string | null): void => {
    const title = pageRel ? findPage(pages, pageRel)?.title ?? pageRel : t('chat.untitled')
    useChat.setState({ current: { ...current, pageRel, title } })
    setPicking(false)
    setQuery('')
    inputRef.current?.focus()
  }

  const suggestions = pageTitle
    ? [t('chat.suggestSummarize'), t('chat.suggestQuizNote'), t('chat.suggestExplainNote')]
    : [t('chat.suggestLearn'), t('chat.suggestWeak'), t('chat.suggestPlan')]

  return (
    <div className="chatstart">
      <h1 className="chatstart__title">{t('chat.startTitle')}</h1>

      <div className="chatstart__box">
        <textarea
          ref={inputRef}
          className="chatstart__input"
          rows={3}
          value={draft}
          placeholder={pageTitle ? t('chat.startPlaceholderNote', { title: pageTitle }) : t('chat.startPlaceholder')}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            // Enter sends, Shift+Enter is a new line (as in other chat apps); ⌘↵ still works.
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              onSend()
            }
          }}
        />
        <div className="chatstart__bar">
          <div className="chatstart__picker" ref={pickerRef}>
            {pageTitle ? (
              <span className="chatstart__note is-on">
                <PageGlyphIcon size={13} />
                <span className="chatstart__notetitle">{pageTitle}</span>
                <button
                  type="button"
                  className="chatstart__clear"
                  aria-label={t('chat.removeNote')}
                  title={t('chat.removeNote')}
                  onClick={() => choose(null)}
                >
                  ×
                </button>
              </span>
            ) : (
              <button type="button" className="chatstart__note" onClick={() => setPicking(!picking)}>
                <PlusIcon size={13} />
                <span>{t('chat.pickNote')}</span>
              </button>
            )}
            {picking && (
              <div className="chatstart__menu">
                <label className="chatstart__search">
                  <SearchIcon size={13} />
                  <input
                    autoFocus
                    value={query}
                    placeholder={t('chat.searchNotes')}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') setPicking(false)
                      if (event.key === 'Enter' && matches[0]) choose(matches[0].relPath)
                    }}
                  />
                </label>
                <div className="chatstart__list">
                  {matches.length === 0 && <div className="chatstart__empty">{t('chat.noNotes')}</div>}
                  {matches.map((page) => (
                    <button
                      key={page.relPath}
                      type="button"
                      className="chatstart__item"
                      onClick={() => choose(page.relPath)}
                    >
                      <PageGlyphIcon size={13} />
                      <span>{page.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {agents.length > 1 && (
            <select
              className="chatstart__agent"
              value={agent?.id ?? ''}
              onChange={(event) => useChat.setState({ current: { ...current, agentId: event.target.value } })}
            >
              {agents.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {t(entry.titleKey)}
                </option>
              ))}
            </select>
          )}

          <span className="chatstart__spacer" />
          <button
            type="button"
            className="plugin-button plugin-button--primary"
            onClick={onSend}
            disabled={busy || !draft.trim() || !agent}
          >
            {t('chat.send')}
          </button>
        </div>
      </div>

      {!agent && <p className="plugin-page__meta">{t('chat.noAgents')}</p>}

      <div className="chatstart__chips">
        {!pageTitle && lastNote && activeRel && (
          <button type="button" className="chatstart__chip" onClick={() => choose(activeRel)}>
            <PageGlyphIcon size={13} />
            {t('chat.aboutNote', { title: lastNote })}
          </button>
        )}
        {suggestions.map((text) => (
          <button
            key={text}
            type="button"
            className="chatstart__chip"
            onClick={() => {
              setDraft(text)
              inputRef.current?.focus()
            }}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}

function flatten(pages: PageLike[], out: { relPath: string; title: string }[] = []) {
  for (const page of pages) {
    out.push({ relPath: page.relPath, title: page.title })
    if (page.children?.length) flatten(page.children, out)
  }
  return out
}
