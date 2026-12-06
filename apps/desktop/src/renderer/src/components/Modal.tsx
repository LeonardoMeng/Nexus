import type { JSX } from 'react'

/** A dialog over the page: title, a form, and a footer of buttons. */
export function Modal({
  title,
  children,
  footer,
  onClose,
}: {
  title: string
  children: JSX.Element | JSX.Element[]
  footer: JSX.Element
  onClose: () => void
}): JSX.Element {
  return (
    <div className="modal" role="dialog" aria-modal="true">
      <div className="modal__scrim" onClick={onClose} />
      <div className="modal__panel">
        <header className="modal__head">
          <h2>{title}</h2>
          <button type="button" className="iconbtn iconbtn--sm" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <div className="modal__form">{children}</div>
        <footer className="modal__foot">{footer}</footer>
      </div>
    </div>
  )
}

export const formField = (label: string, input: JSX.Element, key: string): JSX.Element => (
  <label className="formfield" key={key}>
    <span className="formfield__label">{label}</span>
    {input}
  </label>
)
