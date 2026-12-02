import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../i18n'
import { useApp } from '../store'
import { ChevronDownIcon } from './Icons'
import { CommitDialog } from './CommitDialog'
import { InitRepoDialog } from './InitRepoDialog'

/**
 * Bottom-left corner: not an account, the repository.
 *
 * It answers one question at a glance — "is my work committed?" — and expands
 * into the read-only details. Committing and syncing come later, deliberately
 * behind an explicit click.
 */
export function RepoFooter(): JSX.Element {
  const t = useT()
  const git = useApp((state) => state.git)
  const refreshGit = useApp((state) => state.refreshGit)
  const workspaceName = useApp((state) => state.workspaceName)
  const [open, setOpen] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [initialising, setInitialising] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const gitPull = useApp((state) => state.gitPull)
  const gitPush = useApp((state) => state.gitPush)

  useEffect(() => {
    void refreshGit()
  }, [refreshGit])

  const dirty = git?.changes.length ?? 0
  const state = !git
    ? t('git.checking')
    : !git.isRepo
      ? t('git.noRepo')
      : `${git.branch}${dirty > 0 ? ` · ${t('git.changes', { n: dirty })}` : ''}`

  return (
    <div className="repofooter">
      {open && (
        <>
          <div className="repofooter__scrim" onClick={() => setOpen(false)} />
          <div className="repofooter__popover" role="dialog">
            <header className="repofooter__head">
              <span className="repofooter__name">{workspaceName ?? t('sidebar.private')}</span>
              <span className="repofooter__path" title={git?.root ?? ''}>
                {git?.root ? `…/${git.root.split('/').slice(-2).join('/')}` : ''}
              </span>
            </header>

            {!git?.isRepo ? (
              <>
                <p className="repofooter__hint">{t('git.noRepoHint')}</p>
                <div className="repofooter__actions">
                  <button
                    type="button"
                    className="repofooter__action"
                    onClick={() => {
                      setOpen(false)
                      setInitialising(true)
                    }}
                  >
                    {t('git.initAction')}
                  </button>
                </div>
              </>
            ) : (
              <>
                <dl className="repofooter__facts">
                  <div>
                    <dt>{t('git.branch')}</dt>
                    <dd>{git.branch}</dd>
                  </div>
                  <div>
                    <dt>{t('git.sync')}</dt>
                    <dd>
                      {git.upstream ?? '—'}
                      {git.ahead > 0 && ` · ⇡${git.ahead}`}
                      {git.behind > 0 && ` · ⇣${git.behind}`}
                    </dd>
                  </div>
                </dl>
                {git.lastCommit && <p className="repofooter__last">{git.lastCommit}</p>}
                <div className="repofooter__actions">
                  <button
                    type="button"
                    className="repofooter__action"
                    disabled={dirty === 0}
                    onClick={() => setCommitting(true)}
                  >
                    {t('git.commit')}
                    <span className="repofooter__count">{dirty}</span>
                  </button>
                  <button
                    type="button"
                    className="repofooter__action"
                    disabled={busy !== null || !git.upstream}
                    onClick={() => {
                      setBusy('pull')
                      void gitPull()
                        .then((result) => setNotice(result.ok ? t('git.pulled') : result.message))
                        .finally(() => setBusy(null))
                    }}
                  >
                    {t('git.pull')}
                  </button>
                  <button
                    type="button"
                    className="repofooter__action"
                    disabled={busy !== null || !git.upstream || git.ahead === 0}
                    onClick={() => {
                      setBusy('push')
                      void gitPush()
                        .then((result) => setNotice(result.ok ? t('git.pushed') : result.message))
                        .finally(() => setBusy(null))
                    }}
                  >
                    {t('git.push')}
                  </button>
                </div>
                {notice && <p className="repofooter__notice">{notice}</p>}

                {dirty > 0 && (
                  <ul className="repofooter__files">
                    {git.changes.slice(0, 8).map((change) => (
                      <li key={change.path}>
                        <span className="repofooter__code">{change.status}</span>
                        {change.path}
                      </li>
                    ))}
                    {dirty > 8 && <li>{t('git.moreFiles', { n: dirty - 8 })}</li>}
                  </ul>
                )}
              </>
            )}
          </div>
        </>
      )}

      {initialising && <InitRepoDialog onClose={() => setInitialising(false)} />}

      {committing && git && (
        <CommitDialog files={git.changes} onClose={() => setCommitting(false)} />
      )}

      <button
        type="button"
        className="repofooter__button"
        onClick={() => {
          void refreshGit()
          setOpen(!open)
        }}
      >
        <span className="repofooter__dot" data-dirty={dirty > 0} />
        <span className="repofooter__label">{state}</span>
        <ChevronDownIcon size={12} />
      </button>
    </div>
  )
}
