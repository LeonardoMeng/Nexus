import { useCallback, useEffect, useState } from 'react'
import type { JSX } from 'react'
import { useApp } from '../store'
import { useT } from '../i18n'
import { learner } from '../learner/host.ts'
import type { LearnerUser, OtherLearner } from '../learner/types.ts'

/**
 * Who is learning in this workspace, whether their records go into git, and
 * whose records they can take over. The harness's, so every plugin follows
 * it; lives in Chat → Settings.
 */
export function LearnerSection(): JSX.Element {
  const t = useT()
  const root = useApp((state) => state.root)
  const [user, setUser] = useState<LearnerUser | null>(null)
  const [others, setOthers] = useState<OtherLearner[]>([])
  const [hasOwn, setHasOwn] = useState(false)
  const [isPrivate, setIsPrivate] = useState(false)
  const [name, setName] = useState('')
  const [saved, setSaved] = useState(false)

  const reload = useCallback(async () => {
    const api = learner().api('nexus')
    const me = await api.me()
    setUser(me)
    setName(me.name)
    setOthers(await api.identity.others())
    setHasOwn(await api.identity.hasOwnProgress())
    setIsPrivate(await api.identity.isPrivate())
  }, [])

  useEffect(() => {
    if (root) void reload()
  }, [root, reload])

  const rename = async (): Promise<void> => {
    await learner().api('nexus').identity.rename(name)
    await reload()
    setSaved(true)
  }

  const inherit = async (other: OtherLearner): Promise<void> => {
    const message = hasOwn
      ? t('learner.confirmInheritOverwrite', { name: other.name })
      : t('learner.confirmInherit', { name: other.name })
    if (!window.confirm(message)) return
    await learner().api('nexus').identity.inherit(other.id)
    await reload()
  }

  return (
    <section className="plugin-import" id="learner-records">
      <h2 className="plugin-subtitle">{t('learner.records')}</h2>
      <p className="plugin-page__meta">{t('learner.recordsLead')}</p>

      <div className="formfield">
        <span className="formfield__label">{t('learner.displayName')}</span>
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
          {t('chat.save')}
        </button>
        {saved && <span className="plugin-page__meta">{t('chat.saved')}</span>}
      </div>
      {user && <p className="plugin-page__meta">{t('learner.userId', { id: user.id })}</p>}

      <label className="formfield formfield--row">
        <input
          type="checkbox"
          checked={isPrivate}
          onChange={(event) =>
            void learner()
              .api('nexus')
              .identity.setPrivate(event.target.checked)
              .then(reload)
          }
        />
        <span>{t('learner.keepPrivate')}</span>
      </label>
      <p className="plugin-page__meta">{t('learner.keepPrivateHint')}</p>

      {others.length > 0 && (
        <>
          <h3 className="plugin-subtitle">{t('learner.othersTitle')}</h3>
          <ul className="learners">
            {others.map((other) => (
              <li key={other.id} className="learners__row">
                <span>
                  {t('learner.otherSummary', { name: other.name, points: other.points, reviews: other.evidence })}
                </span>
                <button type="button" className="plugin-button" onClick={() => void inherit(other)}>
                  {t('learner.inherit')}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
