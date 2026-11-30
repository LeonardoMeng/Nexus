import type { JSX } from 'react'
import { AgentIcon, ChatPlusIcon } from './Icons'
import { useT } from '../i18n'

/**
 * Sidebar contents for the Chat section.
 * Entry points only — the conversation UI and agents land in a later version.
 */
export function ChatPanel(): JSX.Element {
  const t = useT()

  return (
    <div className="chatpanel">
      <button className="chatpanel__row" type="button" title={t('chat.soon')}>
        <ChatPlusIcon size={16} />
        <span>{t('chat.newChat')}</span>
      </button>

      <div className="sidebar__section chatpanel__label">{t('chat.agents')}</div>

      <button className="chatpanel__row" type="button" title={t('chat.soon')}>
        <AgentIcon size={16} />
        <span>{t('chat.newAgent')}</span>
      </button>
    </div>
  )
}
