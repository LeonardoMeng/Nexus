import { useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../i18n'
import { useApp } from '../store'

/**
 * Initialise a repository, optionally with a GitHub remote.
 *
 * Nothing happens until the button is pressed: opening a workspace never makes
 * a repository on its own.
 */
export function InitRepoDialog({ onClose }: { onClose: () => void }): JSX.Element {
  const t = useT()
  const refreshGit = useApp((state) => state.refreshGit)
  const [remote, setRemote] = useState('')
  const [initialCommit, setInitialCommit] = useState(true)
  const [push, setPush] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (): Promise<void> => {
    setBusy(true)
    const result = await window.api.git.init(remote, { initialCommit, push })
    setBusy(false)
    if (!result.ok) {
      setError(result.message.split('\n').slice(0, 3).join('\n'))
      return
    }
    await refreshGit()
    onClose()
  }

  return (
    <div className="modal" role="dialog" aria-modal="true">
      <div className="modal__scrim" onClick={onClose} />
      <div className="modal__panel">
        <header className="modal__head">
          <h2>{t('git.initTitle')}</h2>
          <button type="button" className="iconbtn iconbtn--sm" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        <div className="modal__form">
          <label className="formfield">
            <span className="formfield__label">{t('git.remoteLabel')}</span>
            <input
              className="plugin-input"
              autoFocus
              placeholder="https://github.com/user/notes.git"
              value={remote}
              onChange={(event) => setRemote(event.target.value)}
            />
          </label>

          <label className="formfield formfield--row">
            <input
              type="checkbox"
              checked={initialCommit}
              onChange={(event) => setInitialCommit(event.target.checked)}
            />
            <span>{t('git.initialCommit')}</span>
          </label>

          <label className="formfield formfield--row">
            <input
              type="checkbox"
              checked={push}
              disabled={!remote.trim()}
              onChange={(event) => setPush(event.target.checked)}
            />
            <span>{t('git.firstPush')}</span>
          </label>
        </div>

        <footer className="modal__foot">
          {error && <span className="plugin-error">{error}</span>}
          <span className="modal__spacer" />
          <button type="button" className="plugin-button" onClick={onClose}>
            {t('plugin.learn.cancel')}
          </button>
          <button
            type="button"
            className="plugin-button plugin-button--primary"
            disabled={busy || (push && !remote.trim())}
            onClick={() => void submit()}
          >
            {t('git.initAction')}
          </button>
        </footer>
      </div>
    </div>
  )
}
