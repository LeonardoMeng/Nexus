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
import { FolderIcon, NexusMark, PlusIcon } from './Icons'
import { PLUGINS } from '../plugins/registry'

export function Sidebar({ width }: { width: number }): JSX.Element {
  const openPalette = useApp((state) => state.openPalette)
  const pages = useApp((state) => state.pages)
  const workspaceName = useApp((state) => state.workspaceName)
  const navSection = useApp((state) => state.navSection)
  const setNavSection = useApp((state) => state.setNavSection)
  const activePlugin = useApp((state) => state.activePlugin)
  const pluginScreen = useApp((state) => state.pluginScreen)
  const openPlugin = useApp((state) => state.openPlugin)
  const setPluginScreen = useApp((state) => state.setPluginScreen)
  const createPage = useApp((state) => state.createPage)
  const createFolder = useApp((state) => state.createFolder)

  /** The two "+" buttons above the tree create at the workspace root. */
  const createFolderRoot = async (kind: 'page' | 'folder'): Promise<void> => {
    if (kind === 'folder') await createFolder(null, 'New folder')
    else await createPage(null)
  }
  const t = useT()

  const plugin = PLUGINS.find((entry) => entry.id === activePlugin) ?? null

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
          // A plugin takes over the sidebar, so built-in modes only light up
          // when no plugin is open — otherwise two entries stay expanded.
          const active = !plugin && navSection === item.id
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

        {PLUGINS.map((entry) => {
          const active = entry.id === activePlugin
          return (
            <button
              key={entry.id}
              className={`quicknav__item${active ? ' is-active' : ''}`}
              type="button"
              title={t(entry.titleKey)}
              aria-pressed={active}
              onClick={() => openPlugin(entry.id, entry.screens[0]?.id)}
            >
              {entry.icon}
              {active && <span>{t(entry.titleKey)}</span>}
            </button>
          )
        })}
      </nav>

      <div className="sidebar__panel" key={plugin ? `plugin-${plugin.id}` : navSection}>
        {plugin && (
          <nav className="pluginmenu">
            {plugin.screens.map((screen, index) => {
              const previous = plugin.screens[index - 1]
              const startsGroup = Boolean(screen.groupKey) && screen.groupKey !== previous?.groupKey
              return (
                <div key={screen.id}>
                  {startsGroup && (
                    <div className="pluginmenu__group">{t(screen.groupKey as never)}</div>
                  )}
                  <button
                    type="button"
                    className={`pluginmenu__item${screen.id === pluginScreen ? ' is-active' : ''}${
                      screen.groupKey ? ' pluginmenu__item--nested' : ''
                    }`}
                    onClick={() => setPluginScreen(screen.id)}
                  >
                    {t(screen.titleKey)}
                  </button>
                </div>
              )
            })}
          </nav>
        )}

        {!plugin && navSection === 'home' && (
          <>
            <div className="sidebar__section" title={workspaceName}>
              <span>{t('sidebar.private')}</span>
              <span className="sidebar__section-actions">
                <button
                  type="button"
                  className="iconbtn iconbtn--sm"
                  title={t('tree.newPage')}
                  onClick={() => void createFolderRoot('page')}
                >
                  <PlusIcon size={14} />
                </button>
                <button
                  type="button"
                  className="iconbtn iconbtn--sm"
                  title={t('tree.newFolder')}
                  onClick={() => void createFolderRoot('folder')}
                >
                  <FolderIcon size={14} />
                </button>
              </span>
            </div>
            <PageTree />
            {pages.length === 0 && (
              <div className="sidebar__hint">{t('sidebar.empty')}</div>
            )}
          </>
        )}

        {!plugin && navSection === 'chat' && <ChatPanel />}

        {!plugin && navSection === 'calendar' && (
          <div className="sidebar__hint">{t('sidebar.calendarSoon')}</div>
        )}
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
