import type { PluginHostApi } from './types'

/** Host implementation: every plugin gets its own sandboxed storage root. */
export function createPluginApi(pluginId: string): PluginHostApi {
  return {
    workspace: {
      pages: () => window.api.pages.scan(),
      read: (relPath) => window.api.pages.read(relPath),
      outline: (relPath) => window.api.pages.outline(relPath),
      structure: (relPath) => window.api.pages.structure(relPath),
      search: (query) => window.api.search(query),
    },
    data: {
      list: (dir) =>
        dir ? window.api.plugins.listDir(pluginId, dir) : window.api.plugins.list(pluginId),
      read: (file) => window.api.plugins.read(pluginId, file),
      write: (file, contents) => window.api.plugins.write(pluginId, file, contents),
      remove: (file) => window.api.plugins.remove(pluginId, file),
      ignored: (dir) => window.api.plugins.ignored(pluginId, dir),
      setIgnored: (dir, ignored) => window.api.plugins.setIgnored(pluginId, dir, ignored),
    },
    user: {
      current: () => window.api.user.get(),
      rename: (name) => window.api.user.rename(name),
    },
    chats: {
      list: () => window.api.chats.list(),
      read: (id) => window.api.chats.read(id),
    },
    model: {
      // Only Learn has model settings of its own so far; others use the harness's.
      chat: (request) => window.api.llm.chat(request, pluginId === 'learn' ? 'learn' : 'agent'),
    },
    ui: {
      notify: (message) => console.info(`[${pluginId}]`, message),
    },
  }
}
