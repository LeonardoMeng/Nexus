import type { ComponentType, ReactNode } from 'react'
import type { DocStructure, HeadingItem, PageNode } from '@nl/core'
import type { PageDocument, SearchHit } from '../../../shared/api'
import type { LearnerApi } from '../learner/api.ts'
import type { MessageKey } from '../../../shared/i18n'
import type { HarnessContribution } from '../agent/registry.ts'

/**
 * What a plugin may do. Everything privileged goes through the host: a plugin
 * never touches the filesystem or the editor directly.
 */
export interface PluginHostApi {
  workspace: {
    /** Pages of the open workspace, parents before children. */
    pages(): Promise<PageNode[]>
    read(relPath: string): Promise<PageDocument>
    /** Headings of a page, parsed by the host. */
    outline(relPath: string): Promise<HeadingItem[]>
    structure(relPath: string): Promise<DocStructure>
    /** Full-text search over the notes. */
    search(query: string): Promise<SearchHit[]>
  }
  /**
   * Storage owned by this plugin, kept in the workspace
   * (`<workspace>/.nexus/plugins/<id>/`) so it travels with the notes in git.
   * Anything that belongs to one person goes under `users/<userId>/`.
   */
  data: {
    /** Files at the top of the plugin's directory, or of `dir` when given. */
    list(dir?: string): Promise<string[]>
    /** `file` may be a path of up to five segments (`users/<id>/memory/points/<x>.md`). */
    read(file: string): Promise<string | null>
    write(file: string, contents: string): Promise<void>
    remove(file: string): Promise<void>
    /** Whether `dir` is kept out of git (a `.gitignore` of `*` inside it). */
    ignored(dir: string): Promise<boolean>
    setIgnored(dir: string, ignored: boolean): Promise<void>
  }
  /** The person on this machine (`~/.nexus/user.json`). */
  user: {
    current(): Promise<{ id: string; name: string }>
    rename(name: string): Promise<{ id: string; name: string }>
  }
  /**
   * The harness's learner model: knowledge points, mastery, weak points and
   * memory. Plugins read it and report back what they observe; the harness
   * owns it.
   */
  learner: LearnerApi
  ui: {
    notify(message: string): void
    /** Open a harness page: the learner's records (Chat → Settings), My memory, knowledge points or topics. */
    open(target: 'learner-settings' | 'memory' | 'points' | 'topics'): void
  }
}

export interface PluginScreen {
  id: string
  titleKey: MessageKey
  icon?: ReactNode
  /** Optional section label; screens with the same group are listed together. */
  groupKey?: MessageKey
}

export interface PluginDefinition {
  id: string
  /** Label of the sidebar mode button. */
  titleKey: MessageKey
  icon: ReactNode
  /** Entries of the plugin's own menu inside the sidebar. */
  screens: PluginScreen[]
  View: ComponentType<{ api: PluginHostApi; screen: string }>
  /**
   * Buttons the plugin adds to each topic on the harness's Topics page. Each
   * opens `screen` with `pluginArgs` set to `{ topic: <topic id> }`.
   */
  topicActions?: { id: string; labelKey: MessageKey; screen: string }[]
  /**
   * What the plugin gives the harness: agents offered in Chat and tools they
   * may call. Called once with the plugin's own host API.
   */
  harness?: (api: PluginHostApi) => HarnessContribution
}
