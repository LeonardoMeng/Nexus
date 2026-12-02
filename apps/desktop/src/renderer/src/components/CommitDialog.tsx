import { useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../i18n'
import { useApp } from '../store'

/** Commit message + which files go in. Nothing is staged until Confirm. */
export function CommitDialog({
  files,
  onClose,
}: {
  files: { status: string; path: string }[]
  onClose: () => void
}): JSX.Element {
  const t = useT()
  const gitCommit = useApp((state) => state.gitCommit)
  const [message, setMessage] = useState('')
  const [selected, setSelected] = useState<string[]>(files.map((file) => file.path))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const toggle = (path: string): void =>
    setSelected((list) => (list.includes(path) ? list.filter((item) => item !== path) : [...list, path]))

  const submit = async (): Promise<void> => {
    setBusy(true)
    const result = await gitCommit(message, selected)
    setBusy(false)
    if (!result.ok) {
      setError(result.message.split('\n').slice(0, 3).join('\n'))
      return
    }
    onClose()
  }

  return (
    <div className="modal" role="dialog" aria-modal="true">
      <div className="modal__scrim" onClick={onClose} />
      <div className="modal__panel">
        <header className="modal__head">
          <h2>{t('git.commitTitle')}</h2>
          <button type="button" className="iconbtn iconbtn--sm" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        <textarea
          className="plugin-textarea"
          rows={2}
          autoFocus
          placeholder={t('git.commitPlaceholder')}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />

        <ul className="commitfiles">
          {files.map((file) => (
            <li key={file.path}>
              <label>
                <input
                  type="checkbox"
                  checked={selected.includes(file.path)}
                  onChange={() => toggle(file.path)}
                />
                <span className="commitfiles__code">{file.status}</span>
                <span className="commitfiles__path">{file.path}</span>
              </label>
            </li>
          ))}
        </ul>

        <footer className="modal__foot">
          {error && <span className="plugin-error">{error}</span>}
          <span className="modal__spacer" />
          <button type="button" className="plugin-button" onClick={onClose}>
            {t('plugin.learn.cancel')}
          </button>
          <button
            type="button"
            className="plugin-button plugin-button--primary"
            disabled={busy || !message.trim() || selected.length === 0}
            onClick={() => void submit()}
          >
            {t('git.commitAction')}
          </button>
        </footer>
      </div>
    </div>
  )
}
