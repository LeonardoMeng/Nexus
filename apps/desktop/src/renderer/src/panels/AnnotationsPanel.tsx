import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import { useApp } from '../store'
import { useT } from '../i18n'
import { getCurrentEditor } from '../editor/current'
import type { PanelApi } from './types'

interface AnnotationItem {
  anchor: string | null
  title: string
  preview: string
  orphan: boolean
}

/** Every annotation in the open document, in reading order. */
function collectAnnotations(): AnnotationItem[] {
  const editor = getCurrentEditor()
  if (!editor) return []

  const ids = new Set<string>()
  editor.state.doc.descendants((node) => {
    const bid = node.attrs?.bid
    if (bid) ids.add(String(bid))
    return true
  })

  const items: AnnotationItem[] = []
  editor.state.doc.descendants((node) => {
    if (node.type.name !== 'annotation') return true
    const anchor = node.attrs.anchor ? String(node.attrs.anchor) : null
    items.push({
      anchor,
      title: String(node.attrs.title ?? ''),
      preview: node.textContent.trim().slice(0, 80),
      orphan: !anchor || !ids.has(anchor),
    })
    return false
  })
  return items
}

export function AnnotationsPanel({ api }: { api: PanelApi }): JSX.Element {
  const t = useT()
  const activeRel = useApp((state) => state.activeRel)
  const revision = useApp((state) => state.revision)
  const [items, setItems] = useState<AnnotationItem[]>([])

  useEffect(() => {
    const refresh = () => setItems(collectAnnotations())
    refresh()
    const unsubscribe = api.editor.subscribe(refresh)
    return unsubscribe
    // Re-collect when the open page changes.
  }, [api, activeRel, revision])

  return (
    <div className="panel-list">
      {items.length === 0 ? (
        <div className="panel-empty">{t('panel.annotations.empty')}</div>
      ) : (
        <>
          <div className="panel-count">{t('panel.annotations.count', { n: items.length })}</div>
          {items.map((item, index) => (
            <button
              key={`${item.anchor ?? 'orphan'}-${index}`}
              type="button"
              className={`panel-card${item.orphan ? ' is-orphan' : ''}`}
              onClick={() => {
                if (item.anchor) void api.editor.reveal({ relPath: activeRel ?? '', blockId: item.anchor })
              }}
            >
              <span className="panel-card__title">{item.title}</span>
              {item.orphan && <span className="panel-card__badge">{t('panel.annotations.orphan')}</span>}
              <span className="panel-card__body">{item.preview}</span>
            </button>
          ))}
        </>
      )}
    </div>
  )
}
