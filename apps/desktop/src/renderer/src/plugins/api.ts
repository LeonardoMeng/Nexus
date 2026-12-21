import type { PluginHostApi } from './types'
import type { LearnerApi } from '../learner/api.ts'
import { learner } from '../learner/host.ts'
import { useApp } from '../store'
import { useChat } from '../agent/chatState.ts'

/** The learner API for a plugin, forwarding each call to the current workspace's learner. */
function lazyLearner(pluginId: string): LearnerApi {
  const current = (): LearnerApi => learner().api(pluginId)
  return {
    me: () => current().me(),
    points: {
      list: () => current().points.list(),
      get: (id) => current().points.get(id),
      find: (query) => current().points.find(query),
      onPage: (pageRel) => current().points.onPage(pageRel),
      upsert: (points) => current().points.upsert(points),
      remove: (id) => current().points.remove(id),
    },
    topics: {
      list: () => current().topics.list(),
      upsert: (topics) => current().topics.upsert(topics),
      remove: (key) => current().topics.remove(key),
    },
    state: (ids) => current().state(ids),
    evidence: (options) => current().evidence(options),
    weakPoints: (options) => current().weakPoints(options),
    report: (evidence) => current().report(evidence),
    memory: {
      recall: (ids) => current().memory.recall(ids),
      note: (text, pointId) => current().memory.note(text, pointId),
    },
    identity: {
      rename: (name) => current().identity.rename(name),
      others: () => current().identity.others(),
      inherit: (from) => current().identity.inherit(from),
      inheritedFrom: () => current().identity.inheritedFrom(),
      hasOwnProgress: () => current().identity.hasOwnProgress(),
      isPrivate: () => current().identity.isPrivate(),
      setPrivate: (value) => current().identity.setPrivate(value),
    },
    onChange: (listener) => current().onChange(listener),
  }
}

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
    // Resolved on each call, so a plugin always reaches the open workspace's learner.
    learner: lazyLearner(pluginId),
    ui: {
      notify: (message) => console.info(`[${pluginId}]`, message),
      open: (target) => {
        useApp.getState().setNavSection('chat')
        if (target === 'learner-settings') useChat.getState().showSettings()
        else useChat.getState().show(target)
      },
    },
  }
}
