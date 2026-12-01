import { translate } from '../../../shared/i18n'
import { useApp } from '../store'
import { getCurrentEditor } from '../editor/current'
import { flashBlock } from '../editor/FlashHighlight'
import type { PanelApi, PanelAnchor } from './types'

/** Host implementation of the panel contract. Swappable for an iframe bridge. */
export function createPanelApi(): PanelApi {
  return {
    pages: {
      list: () => window.api.pages.scan(),
      read: (relPath) => window.api.pages.read(relPath),
    },

    editor: {
      current: () => {
        const state = useApp.getState()
        const editor = getCurrentEditor()
        const selectionText = editor
          ? editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, ' ')
          : ''
        return { relPath: state.activeRel, selectionText }
      },

      subscribe: (listener: () => void) => {
        const editor = getCurrentEditor()
        if (!editor) return () => {}
        const update = () => listener()
        editor.on('update', update)
        editor.on('selectionUpdate', update)
        return () => {
          editor.off('update', update)
          editor.off('selectionUpdate', update)
        }
      },

      reveal: async (anchor: PanelAnchor) => {

        const state = useApp.getState()
        if (anchor.relPath && state.activeRel !== anchor.relPath) {
          await state.openPage(anchor.relPath)
          await new Promise((resolve) => setTimeout(resolve, 250))
        }

        if (anchor.blockId && flashBlock(getCurrentEditor(), anchor.blockId)) return

        if (anchor.headingText) {
          state.scrollToHeading(
            Math.max(0, state.outline.findIndex((item) => item.text === anchor.headingText)),
          )
        }
      },
    },

    nav: {
      openPage: (relPath) => useApp.getState().openPage(relPath),
    },

    ui: {
      notify: (message) => console.info('[panel]', translate(useApp.getState().locale, 'app.name'), message),
    },
  }
}
