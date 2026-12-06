import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../../i18n'
import type { PluginHostApi } from '../types'
import type { PointStore } from './store.ts'
import type { LearnUser, OtherLearner } from './types.ts'

/**
 * Who you are in this workspace, whether your records go into git, and whose
 * records you can take over. Lives on the Settings screen.
 */
export function RecordsSection({
  api,
  store,
  user,
  others,
  hasOwnProgress,
  isPrivate,
  reload,
}: {
  api: PluginHostApi
  store: PointStore
  user: LearnUser | null
  others: OtherLearner[]
  hasOwnProgress: boolean
  isPrivate: boolean
  reload: () => Promise<void>
}): JSX.Element {
  const t = useT()
  const [name, setName] = useState(user?.name ?? '')
  const [saved, setSaved] = useState(false)

  useEffect(() => setName(user?.name ?? ''), [user?.name])

  const rename = async (): Promise<void> => {
    await api.user.rename(name)
    await store.refreshUser()
    await reload()
    setSaved(true)
  }

  const inherit = async (other: OtherLearner): Promise<void> => {
    const message = hasOwnProgress
      ? t('plugin.learn.confirmInheritOverwrite', { name: other.name })
      : t('plugin.learn.confirmInherit', { name: other.name })
    if (!window.confirm(message)) return
    await store.inherit(other.id)
    await reload()
  }

  return (
    <section className="plugin-import" id="learn-records">
      <h2 className="plugin-subtitle">{t('plugin.learn.records')}</h2>
      <p className="plugin-page__meta">{t('plugin.learn.recordsLead')}</p>

      <div className="formfield">
        <span className="formfield__label">{t('plugin.learn.displayName')}</span>
        <input
          className="plugin-input"
          value={name}
          onChange={(event) => {
            setName(event.target.value)
            setSaved(false)
          }}
        />
      </div>
      <div className="plugin-toolbar">
        <button
          type="button"
          className="plugin-button"
          disabled={!name.trim() || name.trim() === user?.name}
          onClick={() => void rename()}
        >
          {t('plugin.learn.save')}
        </button>
        {saved && <span className="plugin-page__meta">{t('plugin.learn.saved')}</span>}
      </div>
      {user && <p className="plugin-page__meta">{t('plugin.learn.userId', { id: user.id })}</p>}

      <label className="formfield formfield--row">
        <input
          type="checkbox"
          checked={isPrivate}
          onChange={(event) => void store.setPrivate(event.target.checked).then(reload)}
        />
        <span>{t('plugin.learn.keepPrivate')}</span>
      </label>
      <p className="plugin-page__meta">{t('plugin.learn.keepPrivateHint')}</p>

      {others.length > 0 && (
        <>
          <h3 className="plugin-subtitle">{t('plugin.learn.othersTitle')}</h3>
          <ul className="learners">
            {others.map((other) => (
              <li key={other.id} className="learners__row">
                <span>
                  {t('plugin.learn.otherSummary', {
                    name: other.name,
                    points: other.points,
                    reviews: other.reviews,
                  })}
                </span>
                <button type="button" className="plugin-button" onClick={() => void inherit(other)}>
                  {t('plugin.learn.inherit')}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
