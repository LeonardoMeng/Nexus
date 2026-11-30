import type { JSX } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import type { MessageKey } from '../../../shared/i18n'
import { useT } from '../i18n'
import { useApp } from '../store'

interface Point {
  top: number
  left: number
}

const isMac = navigator.platform.toLowerCase().includes('mac')

// ------------------------------------------------------------ selection menu

export function SelectionMenu({ editor }: { editor: Editor | null }): JSX.Element | null {
  const [point, setPoint] = useState<Point | null>(null)
  const t = useT()
  const [linkMode, setLinkMode] = useState(false)
  const [href, setHref] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!editor) return
    const update = () => {
      const { from, to, empty } = editor.state.selection
      if (empty || !editor.isEditable) {
        setPoint(null)
        setLinkMode(false)
        return
      }
      const start = editor.view.coordsAtPos(from)
      const end = editor.view.coordsAtPos(to)
      setPoint({ top: start.top - 46, left: (start.left + end.right) / 2 })
    }
    editor.on('selectionUpdate', update)
    editor.on('blur', () => setPoint(null))
    return () => {
      editor.off('selectionUpdate', update)
    }
  }, [editor])

  useEffect(() => {
    if (linkMode) inputRef.current?.focus()
  }, [linkMode])

  if (!editor || !point) return null

  const button = (label: string, active: boolean, run: () => void, title: string) => (
    <button
      type="button"
      title={title}
      className={`bubble__btn${active ? ' is-active' : ''}`}
      // Keep the selection alive while clicking.
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
    >
      {label}
    </button>
  )

  const chain = () => editor.chain().focus()

  return (
    <div
      className="bubble"
      style={{ top: point.top, left: point.left }}
      onMouseDown={(event) => event.preventDefault()}
    >
      {linkMode ? (
        <input
          ref={inputRef}
          className="bubble__input"
          placeholder={t('editor.linkPrompt')}
          value={href}
          onChange={(event) => setHref(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              const url = href.trim()
              if (url) chain().extendMarkRange('link').setLink({ href: url }).run()
              setLinkMode(false)
              setHref('')
            } else if (event.key === 'Escape') {
              setLinkMode(false)
              setHref('')
            }
          }}
        />
      ) : (
        <>
          {button('B', editor.isActive('bold'), () => chain().toggleBold().run(), t('editor.bold'))}
          {button('I', editor.isActive('italic'), () => chain().toggleItalic().run(), t('editor.italic'))}
          {button('U', editor.isActive('underline'), () => chain().toggleUnderline().run(), t('editor.underline'))}
          {button('S', editor.isActive('strike'), () => chain().toggleStrike().run(), t('editor.strike'))}
          {button('</>', editor.isActive('code'), () => chain().toggleCode().run(), t('editor.code'))}
          {button('🔗', editor.isActive('link'), () => setLinkMode(true), t('editor.link'))}
          <span className="bubble__hint">{isMac ? '⌘' : 'Ctrl'}B</span>
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- slash menu

interface SlashItem {
  key: string
  labelKey: MessageKey
  hintKey: MessageKey
  glyph: string
  run: (editor: Editor) => void
}

const SLASH_ITEMS: SlashItem[] = [
  { key: 'text', labelKey: 'editor.slash.text', hintKey: 'editor.slash.textHint', glyph: '¶', run: (e) => e.chain().focus().setParagraph().run() },
  { key: 'h1', labelKey: 'editor.slash.h1', hintKey: 'editor.slash.h1Hint', glyph: 'H1', run: (e) => e.chain().focus().setNode('heading', { level: 1 }).run() },
  { key: 'h2', labelKey: 'editor.slash.h2', hintKey: 'editor.slash.h2Hint', glyph: 'H2', run: (e) => e.chain().focus().setNode('heading', { level: 2 }).run() },
  { key: 'h3', labelKey: 'editor.slash.h3', hintKey: 'editor.slash.h3Hint', glyph: 'H3', run: (e) => e.chain().focus().setNode('heading', { level: 3 }).run() },
  { key: 'bullet', labelKey: 'editor.slash.bullet', hintKey: 'editor.slash.bulletHint', glyph: '•', run: (e) => e.chain().focus().toggleBulletList().run() },
  { key: 'ordered', labelKey: 'editor.slash.ordered', hintKey: 'editor.slash.orderedHint', glyph: '1.', run: (e) => e.chain().focus().toggleOrderedList().run() },
  { key: 'task', labelKey: 'editor.slash.task', hintKey: 'editor.slash.taskHint', glyph: '☑', run: (e) => e.chain().focus().toggleTaskList().run() },
  { key: 'quote', labelKey: 'editor.slash.quote', hintKey: 'editor.slash.quoteHint', glyph: '❝', run: (e) => e.chain().focus().toggleBlockquote().run() },
  {
    key: 'callout',
    labelKey: 'editor.slash.callout',
    hintKey: 'editor.slash.calloutHint',
    glyph: '💡',
    run: (e) => e.chain().focus().insertContent({ type: 'callout', content: [{ type: 'paragraph' }] }).run(),
  },
  { key: 'code', labelKey: 'editor.slash.code', hintKey: 'editor.slash.codeHint', glyph: '{}', run: (e) => e.chain().focus().toggleCodeBlock().run() },
  {
    key: 'page',
    labelKey: 'editor.slash.page',
    hintKey: 'editor.slash.pageHint',
    glyph: '📄',
    run: (editor) => {
      const state = useApp.getState()
      const parent = state.activeRel
      if (!parent) return
      void (async () => {
        const node = await useApp.getState().createChildPage(parent, 'Untitled')
        if (!node) return
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: `📄 ${node.title}`,
                marks: [{ type: 'link', attrs: { href: node.relPath, target: '_blank' } }],
              },
            ],
          })
          .run()
      })()
    },
  },
  { key: 'divider', labelKey: 'editor.slash.divider', hintKey: 'editor.slash.dividerHint', glyph: '—', run: (e) => e.chain().focus().setHorizontalRule().run() },
]

export function SlashMenu({ editor }: { editor: Editor | null }): JSX.Element | null {
  const [state, setState] = useState<{ query: string; point: Point; start: number } | null>(null)
  const [cursor, setCursor] = useState(0)
  const stateRef = useRef(state)
  stateRef.current = state

  useEffect(() => {
    if (!editor) return
    const inspect = () => {
      const { state: editorState, view } = editor
      const { $from, empty } = editorState.selection
      if (!empty || $from.parent.type.name !== 'paragraph') {
        setState(null)
        return
      }
      const text = $from.parent.textBetween(0, $from.parent.content.size, '\n')
      if (!text.startsWith('/')) {
        setState(null)
        return
      }
      const coords = view.coordsAtPos(editorState.selection.from)
      setState({
        query: text.slice(1),
        point: { top: coords.bottom + 6, left: coords.left },
        start: editorState.selection.from - text.length,
      })
      setCursor(0)
    }
    editor.on('update', inspect)
    editor.on('selectionUpdate', inspect)
    return () => {
      editor.off('update', inspect)
      editor.off('selectionUpdate', inspect)
    }
  }, [editor])

  const t = useT()
  const items = SLASH_ITEMS.filter(
    (item) =>
      !state?.query ||
      t(item.labelKey).toLowerCase().includes(state.query.toLowerCase()) ||
      item.key.includes(state.query.toLowerCase()),
  )

  const close = useCallback(() => {
    setState(null)
    if (!editor) return
    const current = stateRef.current
    if (!current) return
    editor.chain().focus().deleteRange({ from: current.start, to: editor.state.selection.from }).run()
  }, [editor])

  useEffect(() => {
    if (!state || !editor) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      } else if (event.key === 'ArrowDown') {
        event.preventDefault()
        setCursor((index) => Math.min(index + 1, items.length - 1))
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        setCursor((index) => Math.max(index - 1, 0))
      } else if (event.key === 'Enter') {
        event.preventDefault()
        const item = items[cursor]
        if (!item) return
        const from = state.start
        const to = editor.state.selection.from
        editor.chain().focus().deleteRange({ from, to }).run()
        item.run(editor)
        setState(null)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [state, editor, items, cursor, close])

  if (!state || items.length === 0) return null

  return (
    <div className="slash" style={{ top: state.point.top, left: state.point.left }}>
      <div className="slash__title">{t('editor.slash.group')}</div>
      {items.map((item, index) => (
        <button
          key={item.key}
          type="button"
          className={`slash__item${index === cursor ? ' is-active' : ''}`}
          onMouseEnter={() => setCursor(index)}
          onMouseDown={(event) => {
            event.preventDefault()
            const from = state.start
            const to = editor ? editor.state.selection.from : from
            editor?.chain().focus().deleteRange({ from, to }).run()
            item.run(editor as Editor)
            setState(null)
          }}
        >
          <span className="slash__glyph">{item.glyph}</span>
          <span className="slash__text">
            <span className="slash__name">{t(item.labelKey)}</span>
            <span className="slash__hint">{t(item.hintKey)}</span>
          </span>
        </button>
      ))}
    </div>
  )
}
