import type { ComponentType, ReactNode } from 'react'
import type { PageNode } from '@nl/core'
import type { PageDocument } from '../../../shared/api'
import type { MessageKey } from '../../../shared/i18n'

/** Capabilities a panel declares; enforced by the host (docs/PLUGIN-PROTOCOL.md). */
export type Capability = 'workspace:read' | 'workspace:write' | 'exec:js'

export interface PanelAnchor {
  relPath: string
  headingText?: string
  /** Block id (`<!-- ^id -->` in the markdown). */
  blockId?: string
}

/** What a panel may do. Everything privileged goes through the host. */
export interface PanelApi {
  pages: {
    list(): Promise<PageNode[]>
    read(relPath: string): Promise<PageDocument>
  }
  editor: {
    current(): { relPath: string | null; selectionText: string }
    reveal(anchor: PanelAnchor): Promise<void>
    /** Subscribe to document/selection changes; returns an unsubscribe. */
    subscribe(listener: () => void): () => void
  }
  nav: { openPage(relPath: string): Promise<void> }
  ui: { notify(message: string): void }
}

export interface PanelDefinition {
  id: string
  titleKey: MessageKey
  icon: ReactNode
  requires: Capability[]
  Component: ComponentType<{ api: PanelApi }>
}
