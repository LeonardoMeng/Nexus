import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopApi } from '../shared/api'
import type { Locale } from '../shared/i18n'

/**
 * The renderer never touches Node directly. Everything it may do goes through
 * this bridge; it is the seam that keeps the UI layer portable.
 */
const api: DesktopApi = {
  platform: process.platform,
  flags: {
    tocClosed: process.env.NL_TOC_CLOSED === '1',
    smallText: process.env.NL_SMALL_TEXT === '1',
    railClosed: process.env.NL_RAIL_CLOSED === '1',
    locale: process.env.NL_LOCALE === 'zh' ? 'zh' : process.env.NL_LOCALE === 'en' ? 'en' : null,
  },
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  workspace: {
    bootstrap: () => ipcRenderer.invoke('workspace:bootstrap'),
    open: (path) => ipcRenderer.invoke('workspace:open', path ?? null),
    onChanged: (callback) => {
      const listener = (_event: unknown, paths: string[]) => callback(paths)
      ipcRenderer.on('workspace:changed', listener)
      return () => ipcRenderer.removeListener('workspace:changed', listener)
    },
  },
  pages: {
    scan: () => ipcRenderer.invoke('page:scan'),
    read: (relPath) => ipcRenderer.invoke('page:read', relPath),
    outline: (relPath) => ipcRenderer.invoke('page:outline', relPath),
    structure: (relPath) => ipcRenderer.invoke('page:structure', relPath),
    save: (relPath, document) => ipcRenderer.invoke('page:save', relPath, document),
    create: (parentRelPath, title) => ipcRenderer.invoke('page:create', parentRelPath, title),
    createFolder: (parentRelPath, title) =>
      ipcRenderer.invoke('page:create-folder', parentRelPath, title),
    createChild: (parentRelPath, title) => ipcRenderer.invoke('page:create-child', parentRelPath, title),
    rename: (relPath, title) => ipcRenderer.invoke('page:rename', relPath, title),
    trash: (relPath) => ipcRenderer.invoke('page:trash', relPath),
    move: (relPath, newParentRelPath, index) =>
      ipcRenderer.invoke('page:move', relPath, newParentRelPath, index),
  },
  assets: {
    saveImage: (data, mime) => ipcRenderer.invoke('assets:save-image', data, mime),
    importImage: (url) => ipcRenderer.invoke('assets:import-image', url),
  },
  history: {
    list: (relPath) => ipcRenderer.invoke('history:list', relPath),
    read: (relPath, id) => ipcRenderer.invoke('history:read', relPath, id),
    restore: (relPath, id) => ipcRenderer.invoke('history:restore', relPath, id),
  },
  llm: {
    config: (scope) => ipcRenderer.invoke('llm:config', scope),
    save: (scope, patch) => ipcRenderer.invoke('llm:save', scope, patch),
    grade: (request) => ipcRenderer.invoke('llm:grade', request),
    chat: (request, scope) => ipcRenderer.invoke('llm:chat', request, scope),
  },
  chats: {
    list: () => ipcRenderer.invoke('chats:list'),
    read: (id) => ipcRenderer.invoke('chats:read', id),
    save: (chat) => ipcRenderer.invoke('chats:save', chat),
    remove: (id) => ipcRenderer.invoke('chats:remove', id),
  },
  git: {
    status: () => ipcRenderer.invoke('git:status'),
    commit: (message, paths) => ipcRenderer.invoke('git:commit', message, paths),
    pull: () => ipcRenderer.invoke('git:pull'),
    push: () => ipcRenderer.invoke('git:push'),
    init: (remote, options) => ipcRenderer.invoke('git:init', remote, options),
    setRemote: (url) => ipcRenderer.invoke('git:set-remote', url),
  },
  plugins: {
    list: (pluginId) => ipcRenderer.invoke('plugin:list', pluginId),
    read: (pluginId, file) => ipcRenderer.invoke('plugin:read', pluginId, file),
    write: (pluginId, file, contents) =>
      ipcRenderer.invoke('plugin:write', pluginId, file, contents),
    listDir: (pluginId, dir) => ipcRenderer.invoke('plugin:list', pluginId, dir),
    remove: (pluginId, file) => ipcRenderer.invoke('plugin:remove', pluginId, file),
    ignored: (pluginId, dir) => ipcRenderer.invoke('plugin:ignored', pluginId, dir),
    setIgnored: (pluginId, dir, ignored) =>
      ipcRenderer.invoke('plugin:set-ignored', pluginId, dir, ignored),
  },
  user: {
    get: () => ipcRenderer.invoke('user:get'),
    rename: (name) => ipcRenderer.invoke('user:rename', name),
  },
  search: (query) => ipcRenderer.invoke('search:query', query),
  app: {
    rememberPage: (relPath) => ipcRenderer.invoke('app:remember-page', relPath),
    setKeymap: (keymap) => ipcRenderer.invoke('app:set-keymap', keymap),
    setLocale: (locale) => ipcRenderer.invoke('app:set-locale', locale),
    onFullscreen: (callback) => {
      const listener = (_event: unknown, fullscreen: boolean) => callback(fullscreen)
      ipcRenderer.on('app:fullscreen', listener)
      return () => ipcRenderer.removeListener('app:fullscreen', listener)
    },
    onLocale: (callback) => {
      const listener = (_event: unknown, locale: Locale) => callback(locale)
      ipcRenderer.on('app:locale', listener)
      return () => ipcRenderer.removeListener('app:locale', listener)
    },
    onCommand: (callback) => {
      const listener = (_event: unknown, id: string) => callback(id)
      ipcRenderer.on('app:command', listener)
      return () => ipcRenderer.removeListener('app:command', listener)
    },
  },
}

contextBridge.exposeInMainWorld('api', api)
