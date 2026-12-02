import type { ComponentType, ReactNode } from 'react'
import type { DocStructure, HeadingItem, PageNode } from '@nl/core'
import type { PageDocument } from '../../../shared/api'
import type { MessageKey } from '../../../shared/i18n'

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
  }
  /**
   * Storage owned by this plugin, kept in the user's home directory
   * (`~/.nexus/plugins/<id>/`) so it follows the person, not the workspace.
   */
  data: {
    list(): Promise<string[]>
    read(file: string): Promise<string | null>
    write(file: string, contents: string): Promise<void>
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
}
