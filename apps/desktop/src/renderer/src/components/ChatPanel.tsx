import { useEffect, useMemo } from 'react'
import type { JSX } from 'react'
import { findPage } from '@nl/core'
import { BookOpenIcon, ChatPlusIcon, ChatIcon, GearIcon, ListIcon, FolderIcon } from './Icons'
import { useT } from '../i18n'
import { useApp } from '../store'
import { harness } from '../agent/registry.ts'
import { useChat } from '../agent/chatState.ts'

/**
 * Sidebar contents for the Chat section, like a coding harness's session list:
 * start a conversation about the note you were on, reopen an earlier one, or
 * open the harness settings (model, key, budget).
 */
export function ChatPanel(): JSX.Element {
  const t = useT()
  const { agents } = useMemo(() => harness(), [])
  const list = useChat((state) => state.list)
  const current = useChat((state) => state.current)
  const view = useChat((state) => state.view)
  const refresh = useChat((state) => state.refresh)
  const newChat = useChat((state) => state.newChat)
  const open = useChat((state) => state.open)
  const remove = useChat((state) => state.remove)
  const showSettings = useChat((state) => state.showSettings)
  const showMemory = useChat((state) => state.showMemory)
  const show = useChat((state) => state.show)
  const activeRel = useApp((state) => state.activeRel)
  const pages = useApp((state) => state.pages)

  useEffect(() => {
    void refresh()
  }, [refresh])

  const start = (): void => {
    const title = activeRel ? findPage(pages, activeRel)?.title ?? activeRel : t('chat.untitled')
    newChat(activeRel, title, agents[0]?.id ?? '')
  }

  return (
    <div className="chatpanel">
      <button className="chatpanel__row" type="button" onClick={start}>
        <ChatPlusIcon size={16} />
        <span>{t('chat.newChat')}</span>
      </button>
      <button
        className={`chatpanel__row${view === 'settings' ? ' is-active' : ''}`}
        type="button"
        onClick={showSettings}
      >
        <GearIcon size={16} />
        <span>{t('chat.settings')}</span>
      </button>
      <button
        className={`chatpanel__row${view === 'memory' ? ' is-active' : ''}`}
        type="button"
        onClick={showMemory}
      >
        <BookOpenIcon size={16} />
        <span>{t('chat.memory')}</span>
      </button>
      <button
        className={`chatpanel__row${view === 'points' ? ' is-active' : ''}`}
        type="button"
        onClick={() => show('points')}
      >
        <ListIcon size={16} />
        <span>{t('knowledge.points')}</span>
      </button>
      <button
        className={`chatpanel__row${view === 'topics' ? ' is-active' : ''}`}
        type="button"
        onClick={() => show('topics')}
      >
        <FolderIcon size={16} />
        <span>{t('knowledge.topics')}</span>
      </button>

      <div className="sidebar__section chatpanel__label">{t('chat.recent')}</div>

      {list.length === 0 && <div className="chatpanel__empty">{t('chat.noChats')}</div>}
      {list.map((chat) => (
        <div
          key={chat.id}
          className={`chatpanel__row chatpanel__chat${
            view === 'chat' && current?.id === chat.id ? ' is-active' : ''
          }`}
          role="button"
          tabIndex={0}
          onClick={() => void open(chat.id)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void open(chat.id)
          }}
        >
          <ChatIcon size={15} />
          <span className="chatpanel__title">{chat.title}</span>
          <button
            type="button"
            className="chatpanel__remove"
            aria-label={t('chat.delete')}
            title={t('chat.delete')}
            onClick={(event) => {
              event.stopPropagation()
              if (window.confirm(t('chat.confirmDelete', { title: chat.title }))) void remove(chat.id)
            }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  )
}
