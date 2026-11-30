import { ipcMain, dialog, BrowserWindow } from 'electron'
import { listHistory, readHistory, type HistoryEntry } from './history'
import { importImage, saveImage } from './assets'
import { startWatching, stopWatching } from './watcher'
import {
  createChildPage,
  createPage,
  currentWorkspace,
  initWorkspace,
  movePage,
  readPage,
  readPageOutline,
  readPageStructure,
  renamePage,
  savePage,
  scanWorkspace,
  restoreVersion,
  searchPages,
  trashPage,
  type PageDocument,
  type WorkspaceInfo,
} from './workspace'
import { loadState, saveState } from './state'
import { buildMenu, defaultKeymap } from './menu'
import type { Keymap } from '../shared/commands'
import { DEFAULT_LOCALE, translate, type Locale } from '../shared/i18n'

export interface Bootstrap {
  workspace: { root: string; name: string } | null
  pages: Awaited<ReturnType<typeof scanWorkspace>>
  startPage: string | null
}

let currentKeymap: Keymap = defaultKeymap()
let currentLocale: Locale = DEFAULT_LOCALE

function rebuildMenu(): void {
  buildMenu({
    keymap: currentKeymap,
    locale: currentLocale,
    onCommand: sendCommand,
    onLocale: (locale: Locale) => {
      const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
      win?.webContents.send('app:locale', locale)
    },
  })
}

function sendCommand(id: string): void {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  win?.webContents.send('app:command', id)
}

export function broadcastWorkspaceChanged(paths: string[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('workspace:changed', paths)
  }
}

/** (Re)start the filesystem watcher for the current workspace. */
export function watchCurrentWorkspace(): void {
  const current = currentWorkspace()
  stopWatching()
  if (!current) return
  startWatching(current.root, broadcastWorkspaceChanged)
}

export function registerIpc(): void {
  ipcMain.handle('app:set-keymap', (_event, keymap: Keymap) => {
    currentKeymap = { ...defaultKeymap(), ...keymap }
    rebuildMenu()
  })

  ipcMain.handle('app:set-locale', (_event, locale: Locale) => {
    currentLocale = locale
    rebuildMenu()
  })

  ipcMain.handle('workspace:bootstrap', async (): Promise<Bootstrap> => {
    const current = currentWorkspace()
    return {
      workspace: current,
      pages: current ? await scanWorkspace() : [],
      startPage: process.env['NL_START_PAGE'] ?? loadState().lastPage ?? null,
    }
  })

  ipcMain.handle('workspace:open', async (_event, requestedPath?: string | null) => {
    let target = requestedPath ?? null
    if (!target) {
      const result = await dialog.showOpenDialog({
        properties: ['openDirectory', 'createDirectory'],
        title: translate(currentLocale, 'native.openDialogTitle'),
      })
      if (result.canceled || !result.filePaths[0]) return null
      target = result.filePaths[0]
    }
    const info: WorkspaceInfo = await initWorkspace(target)
    saveState({ lastWorkspace: info.root })
    watchCurrentWorkspace()
    return info
  })

  ipcMain.handle('workspace:root', () => currentWorkspace())

  ipcMain.handle('page:scan', async () => scanWorkspace(true))

  ipcMain.handle('page:read', async (_event, relPath: string): Promise<PageDocument> => readPage(relPath))

  ipcMain.handle(
    'page:save',
    async (_event, relPath: string, document: Parameters<typeof savePage>[1]) =>
      savePage(relPath, document),
  )

  ipcMain.handle('page:create', async (_event, parentRel: string | null, title: string) =>
    createPage(parentRel, title),
  )

  ipcMain.handle('page:outline', async (_event, relPath: string) => readPageOutline(relPath))

  ipcMain.handle('page:structure', async (_event, relPath: string) => readPageStructure(relPath))

  ipcMain.handle('page:create-child', async (_event, parentRel: string, title: string) =>
    createChildPage(parentRel, title),
  )

  ipcMain.handle('page:rename', async (_event, relPath: string, title: string) =>
    renamePage(relPath, title),
  )

  ipcMain.handle('page:trash', async (_event, relPath: string) => {
    await trashPage(relPath)
  })

  ipcMain.handle(
    'page:move',
    async (_event, relPath: string, newParentRel: string | null, index: number) => {
      await movePage(relPath, newParentRel, index)
    },
  )

  ipcMain.handle('assets:save-image', async (_event, data: ArrayBuffer, mime: string) =>
    saveImage(data, mime),
  )

  ipcMain.handle('assets:import-image', async (_event, url: string) => importImage(url))

  ipcMain.handle('search:query', async (_event, query: string) => searchPages(query))

  ipcMain.handle('history:list', async (_event, relPath: string): Promise<HistoryEntry[]> =>
    listHistory(relPath),
  )

  ipcMain.handle('history:read', async (_event, relPath: string, id: string) =>
    readHistory(relPath, id),
  )

  ipcMain.handle('history:restore', async (_event, relPath: string, id: string) => {
    await restoreVersion(relPath, id)
  })

  ipcMain.handle('app:remember-page', (_event, relPath: string | null) => {
    saveState({ lastPage: relPath ?? undefined })
  })
}
