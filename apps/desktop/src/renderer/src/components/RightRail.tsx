import type { JSX } from 'react'
import { useApp } from '../store'
import { useT } from '../i18n'

/**
 * Shell of the right-hand column.
 *
 * The panel *content* will come from a registry (see docs/STEP-PLAN.md); for
 * now it is a placeholder so the three-column layout can be laid out and
 * resized before any panel exists.
 */
export function RightRail(): JSX.Element | null {
  const open = useApp((state) => state.railOpen)
  const width = useApp((state) => state.railWidth)
  const toggleRail = useApp((state) => state.toggleRail)
  const t = useT()

  if (!open) return null

  return (
    <aside className="panelrail" style={{ width }} data-testid="rail">
      <div className="panelrail__header">
        <span className="panelrail__title">{t('rail.title')}</span>
        <button
          className="iconbtn iconbtn--sm"
          type="button"
          aria-label={t('rail.close')}
          title={t('rail.close')}
          onClick={toggleRail}
        >
          ×
        </button>
      </div>
      <div className="panelrail__body">
        <div className="panelrail__empty">{t('rail.empty')}</div>
      </div>
    </aside>
  )
}
