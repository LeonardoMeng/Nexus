/**
 * Minimal markdown → HTML renderer.
 *
 * This is NOT the production editor (that is TipTap, M2). It exists so the M0
 * shell can render a real page from a real `.md` file and be pixel-compared
 * against the reference screenshot.
 */

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (ch) => ESCAPES[ch] ?? ch)
}

function inline(text: string, autolink = true): string {
  const pattern = /(\*\*[^*]+\*\*)|(\*[^*]+\*)|(`[^`]+`)|(\[[^\]]*\]\([^)]*\))|(==[^=]+==)/g
  let out = ''
  let cursor = 0

  for (const match of text.matchAll(pattern)) {
    const raw = match[0]
    const index = match.index ?? 0
    out += escapeHtml(text.slice(cursor, index))
    cursor = index + raw.length

    if (raw.startsWith('**')) {
      out += `<strong>${escapeHtml(raw.slice(2, -2))}</strong>`
    } else if (raw.startsWith('`')) {
      out += `<code>${escapeHtml(raw.slice(1, -1))}</code>`
    } else if (raw.startsWith('[')) {
      const link = /\[([^\]]*)\]\(([^)]*)\)/.exec(raw)
      if (link) {
        out += `<a href="${escapeHtml(link[2])}" target="_blank" rel="noreferrer">${escapeHtml(link[1])}</a>`
      } else {
        out += escapeHtml(raw)
      }
    } else if (raw.startsWith('==')) {
      out += `<mark>${escapeHtml(raw.slice(2, -2))}</mark>`
    } else {
      out += `<em>${escapeHtml(raw.slice(1, -1))}</em>`
    }
  }

  out += escapeHtml(text.slice(cursor))

  if (autolink) {
    out = out.replace(
      /(https?:\/\/[^\s<]+)/g,
      (url) => `<a href="${url}" target="_blank" rel="noreferrer">${url}</a>`,
    )
  }
  return out
}

/** Strip a leading YAML frontmatter block. */
export function stripFrontmatter(source: string): { frontmatter: string; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source)
  if (!match) return { frontmatter: '', body: source }
  return { frontmatter: match[1], body: source.slice(match[0].length) }
}

export function renderMarkdown(source: string): string {
  const { body } = stripFrontmatter(source)
  const lines = body.split(/\r?\n/)
  const html: string[] = []

  let paragraph: string[] = []
  let list: { type: 'ul' | 'ol'; items: string[] } | null = null
  let quote: string[] = []

  const flushParagraph = () => {
    if (paragraph.length === 0) return
    html.push(`<p>${inline(paragraph.join(' '))}</p>`)
    paragraph = []
  }

  const flushList = () => {
    if (!list) return
    const items = list.items.map((item) => `<li>${inline(item)}</li>`).join('')
    html.push(`<${list.type}>${items}</${list.type}>`)
    list = null
  }

  const flushQuote = () => {
    if (quote.length === 0) return
    html.push(`<blockquote>${quote.map((line) => `<p>${inline(line)}</p>`).join('')}</blockquote>`)
    quote = []
  }

  const flushAll = () => {
    flushParagraph()
    flushList()
    flushQuote()
  }

  for (const rawLine of lines) {
    const line = rawLine.trimEnd()

    if (line.trim() === '') {
      flushAll()
      continue
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(line)
    if (heading) {
      flushAll()
      const level = Math.min(heading[1].length, 4)
      html.push(`<h${level}>${inline(heading[2])}</h${level}>`)
      continue
    }

    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      flushAll()
      html.push('<hr />')
      continue
    }

    const quoteMatch = /^>\s?(.*)$/.exec(line)
    if (quoteMatch) {
      flushParagraph()
      flushList()
      quote.push(quoteMatch[1])
      continue
    }

    const bullet = /^[-*]\s+(.*)$/.exec(line)
    if (bullet) {
      flushParagraph()
      flushQuote()
      if (!list || list.type !== 'ul') {
        flushList()
        list = { type: 'ul', items: [] }
      }
      list.items.push(bullet[1])
      continue
    }

    const ordered = /^\d+\.\s+(.*)$/.exec(line)
    if (ordered) {
      flushParagraph()
      flushQuote()
      if (!list || list.type !== 'ol') {
        flushList()
        list = { type: 'ol', items: [] }
      }
      list.items.push(ordered[1])
      continue
    }

    flushList()
    flushQuote()
    paragraph.push(line.trim())
  }

  flushAll()
  return html.join('\n')
}
