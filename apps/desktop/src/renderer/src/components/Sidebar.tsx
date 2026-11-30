import type { JSX } from 'react'
import {
  CalendarIcon,
  ChatIcon,
  ChevronDownIcon,
  GearIcon,
  HomeIcon,
  PersonIcon,
  SearchIcon,
} from './Icons'
import { PageTree } from './PageTree'
import { ChatPanel } from './ChatPanel'
import { useApp } from '../store'
import { useT } from '../i18n'
import { NexusMark } from './Icons'

export function Sidebar({ width }: { width: number }): JSX.Element {
  const openPalette = useApp((state) => state.openPalette)
  const pages = useApp((state) => state.pages)
  const workspaceName = useApp((state) => state.workspaceName)
  const navSection = useApp((state) => state.navSection)
  const setNavSection = useApp((state) => state.setNavSection)
  const t = useT()

  const navItems = [
    { id: 'home' as const, label: t('sidebar.home'), icon: <HomeIcon size={15} /> },
    { id: 'chat' as const, label: t('sidebar.chat'), icon: <ChatIcon size={15} /> },
    { id: 'calendar' as const, label: t('sidebar.calendar'), icon: <CalendarIcon size={15} /> },
  ]

  return (
    <aside className="sidebar" style={{ width }}>
      <div className="sidebar__inner">
        <div className="sidebar__brand">
          <NexusMark size={26} />
          <span className="sidebar__brand-name">Nexus</span>
        </div>

        <button className="search" type="button" onClick={() => openPalette(true)}>
        <SearchIcon size={16} />
        <span className="search__label">{t('sidebar.search')}</span>
        <kbd className="search__kbd">⌘K</kbd>
      </button>

      <nav className="quicknav">
        {navItems.map((item) => {
          const active = navSection === item.id
          return (
            <button
              key={item.id}
              className={`quicknav__item${active ? ' is-active' : ''}`}
              type="button"
              title={item.label}
              aria-pressed={active}
              onClick={() => setNavSection(item.id)}
            >
              {item.icon}
              {active && <span>{item.label}</span>}
            </button>
          )
        })}
      </nav>

      <div className="sidebar__panel" key={navSection}>
        {navSection === 'home' && (
          <>
            <div className="sidebar__section" title={workspaceName}>
              {t('sidebar.private')}
            </div>
            <PageTree />
            {pages.length === 0 && (
              <div className="sidebar__hint">{t('sidebar.empty')}</div>
            )}
          </>
        )}

        {navSection === 'chat' && <ChatPanel />}

        {navSection === 'calendar' && <div className="sidebar__hint">日历视图即将支持</div>}
      </div>

        <div className="sidebar__footer">
        <div className="account">
          <span className="account__avatar">L</span>
          <span className="account__name">Lingjun Meng's …</span>
          <ChevronDownIcon size={12} />
          <button className="iconbtn iconbtn--sm" type="button" aria-label="Invite">
            <PersonIcon size={13} />
          </button>
          <button className="iconbtn iconbtn--sm" type="button" aria-label={t('sidebar.more')}>
            <GearIcon size={13} />
          </button>
        </div>
        </div>
      </div>
    </aside>
  )
}
