import { ipcMain, dialog, BrowserWindow } from 'electron'
import { listHistory, readHistory, type HistoryEntry } from './history'
import { importImage, saveImage } from './assets'
import { startWatching, stopWatching } from './watcher'
import {
  createChildPage,
  createFolder,
  currentRoot,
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
import { gitCommit, gitInit, gitPull, gitPush, gitSetRemote, gitStatus } from './git'
import {
  chatWithModel,
  gradeWithModel,
  llmConfigPath,
  readLlmConfig,
  writeLlmConfig,
  type LlmProvider,
  type LlmScope,
} from './llm'
import type { AgentBudget, ChatRequest, Conversation } from '../shared/agent'
import { listChats, readChat, removeChat, saveChat } from './chats'

/** The page this workspace was last on, falling back to the legacy global key. */
function rememberedPage(workspace: { root: string } | null): string | null {
  const state = loadState()
  const root = workspace?.root
  if (root && state.lastPageByRoot?.[root]) return state.lastPageByRoot[root]
  return state.lastPage ?? null
}
import { buildMenu, defaultKeymap } from './menu'
import type { Keymap } from '../shared/commands'
import { DEFAULT_LOCALE, translate, type Locale } from '../shared/i18n'
import { dirname, join } from 'node:path'
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { readUser, renameUser } from './user'


/** Storage id of the harness's learner area (`.nexus/learner/`); see `pluginDir`. */
const LEARNER_AREA = 'nexus.learner'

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

  /**
   * Plugin storage lives outside the workspace: it belongs to the person, not
   * to a particular set of notes, so switching workspaces keeps it.
   */
  const pluginDir = async (pluginId: string): Promise<string> => {
    // The harness's own learner data (knowledge, mastery, memory) sits beside
    // the plugins, in `.nexus/learner/`. Its id has a dot, which no plugin id can.
    if (pluginId === LEARNER_AREA) {
      const dir = process.env.NL_LEARNER_ROOT ?? join(currentRoot(), '.nexus', 'learner')
      await mkdir(dir, { recursive: true })
      return dir
    }
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(pluginId)) throw new Error('invalid plugin id')
    // Plugin data lives inside the workspace (`.nexus/plugins/<id>`), so a
    // commit carries the learning progress along with the notes. The scan skips
    // dot-directories, so it never shows up as a page.
    const base = process.env.NL_PLUGIN_ROOT ?? join(currentRoot(), '.nexus', 'plugins')
    const dir = join(base, pluginId)
    await mkdir(dir, { recursive: true })
    return dir
  }

  /**
   * A path inside the plugin's directory: one to five segments separated by
   * `/`, each a plain name that does not start with a dot. That keeps a plugin
   * out of its neighbours' data and out of hidden files.
   */
  const SEGMENT = /^[\w.-]+$/
  const pluginPath = async (pluginId: string, path: string): Promise<string> => {
    const segments = path.split('/')
    if (
      segments.length === 0 ||
      segments.length > 5 ||
      segments.some((part) => !SEGMENT.test(part) || part.startsWith('.'))
    ) {
      throw new Error('invalid file name')
    }
    return join(await pluginDir(pluginId), ...segments)
  }

  ipcMain.handle('plugin:list', async (_event, pluginId: string, dir?: string) => {
    const base = dir ? await pluginPath(pluginId, dir) : await pluginDir(pluginId)
    const entries = await readdir(base).catch(() => [])
    return entries.filter((name) => !name.startsWith('.'))
  })

  ipcMain.handle('plugin:read', async (_event, pluginId: string, file: string) => {
    return readFile(await pluginPath(pluginId, file), 'utf8').catch(() => null)
  })

  ipcMain.handle('plugin:write', async (_event, pluginId: string, file: string, contents: string) => {
    const path = await pluginPath(pluginId, file)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, contents, 'utf8')
  })

  ipcMain.handle('plugin:remove', async (_event, pluginId: string, file: string) => {
    await unlink(await pluginPath(pluginId, file)).catch(() => undefined)
  })

  /**
   * Keep a plugin sub-directory out of git: a `.gitignore` of `*` inside it
   * ignores the directory and itself. Files already committed stay tracked
   * until they are removed from the index.
   */
  ipcMain.handle('plugin:ignored', async (_event, pluginId: string, dir: string) => {
    const path = join(await pluginPath(pluginId, dir), '.gitignore')
    return (await readFile(path, 'utf8').catch(() => null)) !== null
  })

  ipcMain.handle(
    'plugin:set-ignored',
    async (_event, pluginId: string, dir: string, ignored: boolean) => {
      const base = await pluginPath(pluginId, dir)
      const path = join(base, '.gitignore')
      if (ignored) {
        await mkdir(base, { recursive: true })
        await writeFile(path, '*\n', 'utf8')
      } else {
        await unlink(path).catch(() => undefined)
      }
    },
  )

  ipcMain.handle('user:get', async () => readUser())
  ipcMain.handle('user:rename', async (_event, name: string) => renameUser(name))

  ipcMain.handle('llm:config', async (_event, scope: LlmScope) => ({
    ...(await readLlmConfig(scope)),
    path: llmConfigPath(scope),
  }))

  ipcMain.handle(
    'llm:save',
    async (
      _event,
      scope: LlmScope,
      patch: { provider?: LlmProvider; model?: string; apiKey?: string; budget?: Partial<AgentBudget> },
    ) => writeLlmConfig(scope, patch),
  )

  ipcMain.handle(
    'llm:grade',
    async (_event, request: { prompt: string; reference: string; answer: string }) =>
      gradeWithModel(request),
  )

  ipcMain.handle('llm:chat', async (_event, request: ChatRequest, scope?: LlmScope) =>
    chatWithModel(request, scope === 'learn' ? 'learn' : 'agent'),
  )

  ipcMain.handle('chats:list', async () => listChats(currentRoot()))
  ipcMain.handle('chats:read', async (_event, id: string) => readChat(id))
  ipcMain.handle('chats:save', async (_event, chat: Conversation) =>
    saveChat({ ...chat, workspace: currentRoot() }),
  )
  ipcMain.handle('chats:remove', async (_event, id: string) => removeChat(id))

  ipcMain.handle('git:status', async () => gitStatus())

  ipcMain.handle('git:commit', async (_event, message: string, paths: string[]) =>
    gitCommit(message, paths),
  )

  ipcMain.handle('git:pull', async () => gitPull())

  ipcMain.handle('git:init', async (_event, remote: string, options: { initialCommit: boolean; push: boolean }) =>
    gitInit(remote, options),
  )

  ipcMain.handle('git:set-remote', async (_event, url: string) => gitSetRemote(url))

  ipcMain.handle('git:push', async () => gitPush())

  ipcMain.handle('app:set-locale', (_event, locale: Locale) => {
    currentLocale = locale
    rebuildMenu()
  })

  ipcMain.handle('workspace:bootstrap', async (): Promise<Bootstrap> => {
    const current = currentWorkspace()
    return {
      workspace: current,
      pages: current ? await scanWorkspace() : [],
      startPage: process.env['NL_START_PAGE'] ?? rememberedPage(current),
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

  ipcMain.handle('page:create-folder', async (_event, parentRel: string | null, title: string) =>
    createFolder(parentRel, title),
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
    const root = currentWorkspace()?.root
    saveState({
      lastPage: relPath ?? undefined,
      ...(root && relPath
        ? { lastPageByRoot: { ...(loadState().lastPageByRoot ?? {}), [root]: relPath } }
        : {}),
    })
  })
}
