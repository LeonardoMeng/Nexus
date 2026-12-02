import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../i18n'
import type { PluginHostApi } from './types'

/**
 * Placeholder used while the host shell is being built: it proves that a
 * plugin can render in the main area, draw its own sidebar menu, read the
 * workspace and persist data outside of it.
 */
export function LearnView({ api, screen }: { api: PluginHostApi; screen: string }): JSX.Element {
  const t = useT()
  const [files, setFiles] = useState<string[]>([])
  const [pages, setPages] = useState(0)

  useEffect(() => {
    void api.data.list().then(setFiles)
    void api.workspace.pages().then((list) => setPages(list.length))
  }, [api])

  if (screen === 'points') {
    return (
      <div className="plugin-page">
        <h1>{t('plugin.learn.points')}</h1>
        <p className="plugin-page__lead">{t('plugin.learn.pointsLead')}</p>
        <p className="plugin-page__meta">{t('plugin.learn.empty')}</p>
      </div>
    )
  }

  if (screen === 'settings') {
    return (
      <div className="plugin-page">
        <h1>{t('plugin.learn.settings')}</h1>
        <p className="plugin-page__lead">{t('plugin.learn.settingsLead')}</p>
        <button
          type="button"
          className="plugin-button"
          onClick={() => {
            const stamp = new Date().toISOString()
            void api.data
              .write('smoke.json', JSON.stringify({ checkedAt: stamp }, null, 2))
              .then(() => api.data.list())
              .then(setFiles)
          }}
        >
          {t('plugin.learn.smokeTest')}
        </button>
      </div>
    )
  }

  return (
    <div className="plugin-page">
      <h1>{t('plugin.learn.review')}</h1>
      <p className="plugin-page__lead">{t('plugin.learn.reviewLead')}</p>
      <dl className="plugin-facts">
        <div>
          <dt>{t('plugin.learn.pages')}</dt>
          <dd>{pages}</dd>
        </div>
        <div>
          <dt>{t('plugin.learn.files')}</dt>
          <dd>{files.length === 0 ? '—' : files.join(', ')}</dd>
        </div>
      </dl>
    </div>
  )
}
