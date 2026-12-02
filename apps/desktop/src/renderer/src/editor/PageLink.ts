import { Node } from '@tiptap/core'

/**
 * A sub-page link, as an inline atom.
 *
 * It used to be a `link` mark on the title text, which meant selecting the text
 * and typing replaced it — the mark went away, the heading stayed, and the page
 * became an orphan. As an atom the title cannot be edited piecemeal: renaming
 * happens in the page tree, where every reference is rewritten.
 *
 * Markdown form stays readable and git-friendly: `📄 [Title](path/to/Page.md)`.
 */
export interface PageLinkAttrs {
  relPath: string
  title: string
}

export const PageLink = Node.create({
  name: 'pageLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      relPath: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-rel-path') ?? '',
        renderHTML: (attributes) => ({ 'data-rel-path': attributes.relPath }),
      },
      title: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-title') ?? '',
        renderHTML: (attributes) => ({ 'data-title': attributes.title }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-page-link]' }]
  },

  renderHTML({ node }) {
    return [
      'span',
      {
        'data-page-link': '',
        'data-rel-path': String(node.attrs.relPath),
        'data-title': String(node.attrs.title),
        class: 'nb-pagelink-node',
        title: String(node.attrs.title),
      },
      `📄 ${String(node.attrs.title)}`,
    ]
  },

  renderText({ node }) {
    return `📄 ${String(node.attrs.title)}`
  },
})
