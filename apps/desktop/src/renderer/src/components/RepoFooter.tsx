import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../i18n'
import { useApp } from '../store'
import { ChevronDownIcon } from './Icons'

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
              <p className="repofooter__hint">{t('git.noRepoHint')}</p>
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
