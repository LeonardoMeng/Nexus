import { useMemo } from 'react'
import type { JSX } from 'react'
import { useT } from '../i18n'
import { useApp } from '../store'
import { PLUGINS } from '../plugins/registry'
import { createPluginApi } from '../plugins/api'

/**
 * Main-area host for a plugin.
 *
 * The plugin gets its own API instance (storage rooted at `~/.nexus/plugins/<id>`)
 * and renders inside `.main`, so it inherits the app's theme tokens.
 */
export function PluginSurface({
  pluginId,
  screen,
}: {
  pluginId: string
  screen: string
}): JSX.Element {
  const t = useT()
  const closePlugin = useApp((state) => state.closePlugin)
  const plugin = PLUGINS.find((entry) => entry.id === pluginId)
  const api = useMemo(() => createPluginApi(pluginId), [pluginId])

  if (!plugin) {
    return (
      <main className="main">
        <div className="plugin-page">
          <h1>{t('plugin.learn.title')}</h1>
          <p className="plugin-page__lead">{pluginId}</p>
          <button type="button" className="plugin-button" onClick={closePlugin}>
            {t('history.close')}
          </button>
        </div>
      </main>
    )
  }

  return (
    <main className="main">
      <div className="main-body plugin-body">
        <div className="plugin-scroll">
          <plugin.View api={api} screen={screen} />
        </div>
      </div>
    </main>
  )
}
