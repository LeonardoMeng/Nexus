import { Marked, type Tokens } from 'marked'
import katex from 'katex'
import { mathBlockExtension, mathExtension } from '../editor/mathMarkdown.ts'

/**
 * Markdown → HTML for chat messages.
 *
 * Model output is untrusted, so raw HTML in it is shown as text, links only
 * keep http(s) and mailto (and open outside the app), and images become their
 * alt text. Formulas use the same `$…$` / `$$…$$` rules as the editor.
 */
const escape = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const math = (latex: string, displayMode: boolean): string => {
  try {
    return katex.renderToString(latex, { displayMode, throwOnError: true, strict: false })
  } catch {
    return `<code>${escape(displayMode ? `$$${latex}$$` : `$${latex}$`)}</code>`
  }
}

const SAFE_URL = /^(https?:|mailto:)/i

const chat = new Marked({ gfm: true, breaks: true })
chat.use({
  extensions: [
    { ...mathExtension, renderer: (token) => math((token as unknown as { latex: string }).latex, false) },
    { ...mathBlockExtension, renderer: (token) => math((token as unknown as { latex: string }).latex, true) },
  ],
  renderer: {
    html(token: Tokens.HTML | Tokens.Tag) {
      return escape(token.text)
    },
    link(token: Tokens.Link) {
      const label = this.parser.parseInline(token.tokens)
      if (!SAFE_URL.test(token.href.trim())) return label
      const title = token.title ? ` title="${escape(token.title)}"` : ''
      return `<a href="${escape(token.href)}"${title} target="_blank" rel="noreferrer">${label}</a>`
    },
    image(token: Tokens.Image) {
      return escape(token.text || token.href)
    },
  },
})

export function renderChatMarkdown(text: string): string {
  return chat.parse(text, { async: false }) as string
}
