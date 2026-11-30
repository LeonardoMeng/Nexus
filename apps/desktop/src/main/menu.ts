import { app, Menu, type MenuItemConstructorOptions } from 'electron'
import { COMMANDS, DEFAULT_KEYMAP, type Keymap } from '../shared/commands'
import { LOCALES, translate, type Locale, type MessageKey, type Vars } from '../shared/i18n'

export interface MenuOptions {
  keymap: Keymap
  locale: Locale
  onCommand: (id: string) => void
  onLocale: (locale: Locale) => void
}

/**
 * Native application menu.
 *
 * Accelerators are shown but NOT registered (`registerAccelerator: false`):
 * the renderer owns key handling so users can rebind shortcuts without the
 * menu silently swallowing them. Labels come from the shared dictionaries, so
 * the menu follows the UI language.
 */
export function buildMenu({ keymap, locale, onCommand, onLocale }: MenuOptions): void {
  const t = (key: MessageKey, vars?: Vars): string => translate(locale, key, vars)

  const command = (id: string): MenuItemConstructorOptions => {
    const definition = COMMANDS.find((item) => item.id === id)
    return {
      label: definition ? t(definition.labelKey) : id,
      accelerator: keymap[id] || undefined,
      registerAccelerator: false,
      click: () => onCommand(id),
    }
  }

  const template: MenuItemConstructorOptions[] = [
    {
      label: t('app.name'),
      submenu: [
        { role: 'about', label: t('native.about', { name: app.name }) },
        { type: 'separator' },
        command('settings'),
        { type: 'separator' },
        { role: 'hide', label: t('native.hide') },
        { role: 'hideOthers', label: t('native.hideOthers') },
        { role: 'unhide', label: t('native.unhide') },
        { type: 'separator' },
        { role: 'quit', label: t('native.quit') },
      ],
    },
    {
      label: t('native.file'),
      submenu: [
        command('new-page'),
        command('new-subpage'),
        { type: 'separator' },
        command('new-tab'),
        command('close-tab'),
        { type: 'separator' },
        command('open-workspace'),
        { type: 'separator' },
        { role: 'close', label: t('native.closeWindow') },
      ],
    },
    { role: 'editMenu', label: t('native.edit') },
    {
      label: t('native.view'),
      submenu: [
        command('search'),
        { type: 'separator' },
        command('toggle-sidebar'),
        command('toggle-outline'),
        command('toggle-rail'),
        { type: 'separator' },
        {
          label: t('native.language'),
          submenu: LOCALES.map((item) => ({
            label: item.label,
            type: 'radio' as const,
            checked: item.id === locale,
            click: () => onLocale(item.id),
          })),
        },
        { type: 'separator' },
        { role: 'resetZoom', label: t('native.actualSize') },
        { role: 'zoomIn', label: t('native.zoomIn') },
        { role: 'zoomOut', label: t('native.zoomOut') },
        { type: 'separator' },
        { role: 'togglefullscreen', label: t('native.fullscreen') },
      ],
    },
    { role: 'windowMenu', label: t('native.window') },
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

export function defaultKeymap(): Keymap {
  return { ...DEFAULT_KEYMAP }
}
