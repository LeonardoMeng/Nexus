import type { ComponentType, ReactNode } from 'react'
import type { DocStructure, HeadingItem, PageNode } from '@nl/core'
import type { PageDocument, SearchHit } from '../../../shared/api'
import type { ChatReply, ChatRequest, Conversation, ConversationSummary } from '../../../shared/agent.ts'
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
  /** Past conversations in this workspace, read-only (they stay on this machine). */
  chats: {
    list(): Promise<ConversationSummary[]>
    read(id: string): Promise<Conversation | null>
  }
  /**
   * The plugin's own model (its own settings, not the harness's), for work it
   * does outside a conversation. The key never leaves the main process.
   */
  model: {
    chat(request: ChatRequest): Promise<ChatReply>
  }
  ui: { notify(message: string): void }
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
   * What the plugin gives the harness: agents offered in Chat and tools they
   * may call. Called once with the plugin's own host API.
   */
  harness?: (api: PluginHostApi) => HarnessContribution
  /**
   * A page showing what the plugin's agents remember about the person, for
   * Chat's "Memory" entry. Rendered with the plugin's own host API.
   */
  MemoryView?: ComponentType<{ api: PluginHostApi }>
  /**
   * Work the plugin does on its own while a workspace is open (Learn: the
   * daily memory sorting). Called when a workspace opens; the returned
   * function is called when it closes.
   */
  background?: (api: PluginHostApi) => () => void
}
