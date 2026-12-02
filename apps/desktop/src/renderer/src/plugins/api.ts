import type { PluginHostApi } from './types'

/** Host implementation: every plugin gets its own sandboxed storage root. */
export function createPluginApi(pluginId: string): PluginHostApi {
  return {
    workspace: {
      pages: () => window.api.pages.scan(),
      read: (relPath) => window.api.pages.read(relPath),
      outline: (relPath) => window.api.pages.outline(relPath),
      structure: (relPath) => window.api.pages.structure(relPath),
    },
    data: {
      list: () => window.api.plugins.list(pluginId),
      read: (file) => window.api.plugins.read(pluginId, file),
      write: (file, contents) => window.api.plugins.write(pluginId, file, contents),
    },
    ui: {
      notify: (message) => console.info(`[${pluginId}]`, message),
    },
  }
}
