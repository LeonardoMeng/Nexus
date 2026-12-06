import { useCallback, useEffect, useMemo, useState } from 'react'
import type { JSX } from 'react'
import { useApp } from '../store'
import { useT } from '../i18n'
import { formatDateTime } from '../../../shared/i18n'
import {
  pointTemplate,
  type ChangeEntry,
  type DreamState,
  type InboxEntry,
  type MemoryKind,
  type PointPage,
} from '../learner/memory.ts'
import { nextRunAt } from '../learner/dream.ts'
import { isDreaming, runDream } from '../learner/dreamRunner.ts'
import { learner } from '../learner/host.ts'
import type { KnowledgePoint } from '../learner/types.ts'

type Selection = { kind: MemoryKind; pointId?: string }

const same = (a: Selection, b: Selection): boolean => a.kind === b.kind && a.pointId === b.pointId

/**
 * "My memory": everything the harness remembers about you, as plain files
 * you can read, edit and delete, the unsorted notes from chats and plugins,
 * the daily sorting, and a log of every change with undo.
 */
export function MemoryView(): JSX.Element {
  const t = useT()
  const locale = useApp((state) => state.locale)
  const root = useApp((state) => state.root)
  const memory = useMemo(() => learner().memory, [root])
  const [pages, setPages] = useState<PointPage[]>([])
  const [inbox, setInbox] = useState<InboxEntry[]>([])
  const [changes, setChanges] = useState<ChangeEntry[]>([])
  const [dreamState, setDreamState] = useState<DreamState | null>(null)
  const [dreaming, setDreaming] = useState(isDreaming())
  const [selected, setSelected] = useState<Selection>({ kind: 'overview' })
  const [text, setText] = useState<string | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [newPoint, setNewPoint] = useState('')
  const [points, setPoints] = useState<KnowledgePoint[]>([])

  useEffect(() => {
    void learner().knowledge.points().then(setPoints)
  }, [root])

  const reload = useCallback(async () => {
    setPages(await memory.points())
    setInbox((await memory.inbox()).reverse())
    setChanges(await memory.changelog(50))
    setDreamState(await memory.dreamState())
  }, [memory])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => {
    setDraft(null)
    setError('')
    void memory.read(selected.kind, selected.pointId).then(setText)
  }, [memory, selected, changes])

  const label = (selection: Selection): string => {
    if (selection.kind === 'overview') return t('learner.memoryOverview')
    if (selection.kind === 'profile') return t('learner.memoryProfile')
    return pages.find((page) => page.pointId === selection.pointId)?.name ?? selection.pointId ?? ''
  }

  const fileLabel = (file: string): string => {
    if (file === 'MEMORY.md') return t('learner.memoryOverview')
    if (file === 'profile.md') return t('learner.memoryProfile')
    const id = file.replace(/^points\//, '').replace(/\.md$/, '')
    return pages.find((page) => page.pointId === id)?.name ?? points.find((point) => point.id === id)?.name ?? id
  }

  const save = async (): Promise<void> => {
    if (draft === null) return
    try {
      await memory.save(selected.kind, draft, { by: 'you', pointId: selected.pointId })
      setDraft(null)
      setError('')
      await reload()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const createPage = async (): Promise<void> => {
    const point = points.find((entry) => entry.id === newPoint)
    if (!point) return
    const today = new Date().toISOString().slice(0, 10)
    await memory.save('point', pointTemplate(point.id, point.name, today, locale !== 'zh'), {
      by: 'you',
      pointId: point.id,
    })
    setNewPoint('')
    await reload()
    setSelected({ kind: 'point', pointId: point.id })
  }

  const sortNow = async (): Promise<void> => {
    setDreaming(true)
    try {
      await runDream(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setDreaming(false)
      await reload()
    }
  }

  const setPaused = async (paused: boolean): Promise<void> => {
    await memory.saveDreamState({ ...(await memory.dreamState()), paused })
    await reload()
  }

  const undoBatch = async (batch: string): Promise<void> => {
    if (!window.confirm(t('learner.memoryConfirmUndoBatch'))) return
    // Newest first, so each file ends up as it was before the run.
    for (const change of changes.filter((entry) => entry.batch === batch)) await memory.undo(change)
    await reload()
  }

  const removePage = async (): Promise<void> => {
    if (selected.kind !== 'point' || !selected.pointId) return
    if (!window.confirm(t('learner.memoryConfirmDelete', { name: label(selected) }))) return
    await memory.removePoint(selected.pointId, 'you')
    setSelected({ kind: 'overview' })
    await reload()
  }

  const withPage = new Set(pages.map((page) => page.pointId))
  const entries: Selection[] = [
    { kind: 'overview' },
    { kind: 'profile' },
    ...pages.map((page) => ({ kind: 'point' as const, pointId: page.pointId })),
  ]
  const statusLabel = (status: PointPage['status']): string =>
    status === 'settled'
      ? t('learner.memorySettled')
      : status === 'archived'
        ? t('learner.memoryArchived')
        : t('learner.memoryActive')
  const byLabel = (by: string): string =>
    by === 'you' ? t('learner.memoryByYou') : by === 'tutor' ? t('learner.memoryByTutor') : by === 'dream' ? t('learner.memoryByDream') : by.replace(/^plugin:/, '')

  return (
    <div className="plugin-page memory">
      <h1>{t('learner.memory')}</h1>
      <p className="plugin-page__lead">{t('learner.memoryLead')}</p>

      <div className="memory__layout">
        <nav className="memory__list">
          {entries.map((entry) => {
            const page = entry.pointId ? pages.find((item) => item.pointId === entry.pointId) : null
            return (
              <button
                key={`${entry.kind}:${entry.pointId ?? ''}`}
                type="button"
                className={`memory__item${same(entry, selected) ? ' is-active' : ''}`}
                onClick={() => setSelected(entry)}
              >
                <span>{label(entry)}</span>
                {page && <span className="memory__status">{statusLabel(page.status)}</span>}
              </button>
            )
          })}
          <div className="memory__new">
            <select className="plugin-select" value={newPoint} onChange={(event) => setNewPoint(event.target.value)}>
              <option value="">{t('learner.memoryNewPage')}</option>
              {points
                .filter((point) => !withPage.has(point.id))
                .map((point) => (
                  <option key={point.id} value={point.id}>
                    {point.name}
                  </option>
                ))}
            </select>
            <button type="button" className="plugin-button" disabled={!newPoint} onClick={() => void createPage()}>
              {t('learner.memoryCreate')}
            </button>
          </div>
        </nav>

        <section className="memory__body">
          <div className="memory__toolbar">
            <h2 className="plugin-subtitle">{label(selected)}</h2>
            {draft === null ? (
              <>
                <button type="button" className="plugin-button" onClick={() => setDraft(text ?? '')}>
                  {t('learner.memoryEdit')}
                </button>
                {selected.kind === 'point' && (
                  <button type="button" className="plugin-button" onClick={() => void removePage()}>
                    {t('learner.memoryDelete')}
                  </button>
                )}
              </>
            ) : (
              <>
                <button type="button" className="plugin-button plugin-button--primary" onClick={() => void save()}>
                  {t('plugin.learn.save')}
                </button>
                <button type="button" className="plugin-button" onClick={() => setDraft(null)}>
                  {t('learner.memoryCancel')}
                </button>
              </>
            )}
          </div>
          {error && <p className="memory__error">{error}</p>}
          {draft !== null ? (
            <textarea
              className="plugin-textarea memory__editor"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              spellCheck={false}
            />
          ) : text ? (
            <pre className="memory__text">{text}</pre>
          ) : (
            <p className="plugin-page__meta">{t('learner.memoryEmpty')}</p>
          )}
          <p className="plugin-page__meta">
            {t('learner.memoryLimit', {
              lines: selected.kind === 'point' ? 80 : selected.kind === 'profile' ? 40 : 60,
            })}
          </p>
        </section>
      </div>

      <section className="memory__section">
        <h2 className="plugin-subtitle">{t('learner.dream')}</h2>
        <p className="plugin-page__meta">{t('learner.dreamLead')}</p>
        <DreamStatus state={dreamState} locale={locale} />
        <div className="memory__toolbar">
          <button
            type="button"
            className="plugin-button plugin-button--primary"
            disabled={dreaming}
            onClick={() => void sortNow()}
          >
            {dreaming ? t('learner.dreamRunning') : t('learner.dreamNow')}
          </button>
          <label className="memory__check">
            <input
              type="checkbox"
              checked={dreamState?.paused ?? false}
              onChange={(event) => void setPaused(event.target.checked)}
            />
            {t('learner.dreamPause')}
          </label>
        </div>
      </section>

      <section className="memory__section">
        <h2 className="plugin-subtitle">{t('learner.memoryInbox')}</h2>
        <p className="plugin-page__meta">{t('learner.memoryInboxLead')}</p>
        {inbox.length === 0 ? (
          <p className="plugin-page__meta">{t('learner.memoryInboxEmpty')}</p>
        ) : (
          <ul className="memory__rows">
            {inbox.map((entry) => (
              <li key={entry.id}>
                <span className="memory__when">{formatDateTime(locale, Date.parse(entry.at))}</span>
                <span className="memory__what">
                  {entry.text}
                  {entry.pointId && <span className="memory__status">{fileLabel(`points/${entry.pointId}.md`)}</span>}
                </span>
                <button
                  type="button"
                  className="plugin-button"
                  onClick={() => void memory.forget(entry.id).then(reload)}
                >
                  {t('learner.memoryDelete')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="memory__section">
        <h2 className="plugin-subtitle">{t('learner.memoryChanges')}</h2>
        {changes.length === 0 ? (
          <p className="plugin-page__meta">{t('learner.memoryChangesEmpty')}</p>
        ) : (
          <ul className="memory__rows">
            {changes.map((change) => (
              <li key={change.id}>
                <span className="memory__when">{formatDateTime(locale, Date.parse(change.at))}</span>
                <details className="memory__what">
                  <summary>
                    {byLabel(change.by)} ·{' '}
                    {change.before === null
                      ? t('learner.memoryCreated')
                      : change.after === null
                        ? t('learner.memoryRemoved')
                        : t('learner.memoryChanged')}{' '}
                    {fileLabel(change.file)}
                    {change.reason ? ` · ${change.reason}` : ''}
                  </summary>
                  <div className="memory__diff">
                    <pre>{change.before ?? '—'}</pre>
                    <pre>{change.after ?? '—'}</pre>
                  </div>
                </details>
                <button
                  type="button"
                  className="plugin-button"
                  onClick={() => void memory.undo(change).then(reload)}
                >
                  {t('learner.memoryUndo')}
                </button>
                {change.batch && (
                  <button type="button" className="plugin-button" onClick={() => void undoBatch(change.batch as string)}>
                    {t('learner.memoryUndoBatch')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}



/** Last run, its result, and when the next one is due. */
function DreamStatus({ state, locale }: { state: DreamState | null; locale: 'en' | 'zh' }): JSX.Element {
  const t = useT()
  const last = state?.runs.at(-1)
  const next = state ? nextRunAt(state) : null
  const result = !last
    ? t('learner.dreamNever')
    : last.result === 'ok'
      ? t('learner.dreamOk', { chats: last.chats, notes: last.notes, changes: last.changes })
      : last.result === 'skipped'
        ? t('learner.dreamSkipped', { reason: last.reason ?? '' })
        : t('learner.dreamFailed', { reason: last.reason ?? '' })
  return (
    <ul className="memory__rows">
      <li>
        <span className="memory__when">{t('learner.dreamLast')}</span>
        <span className="memory__what">
          {last ? `${formatDateTime(locale, Date.parse(last.at))} · ` : ''}
          {result}
          {last && last.chars > 0 ? ` · ${t('learner.dreamChars', { n: last.chars })}` : ''}
        </span>
      </li>
      <li>
        <span className="memory__when">{t('learner.dreamNext')}</span>
        <span className="memory__what">
          {state?.paused
            ? t('learner.dreamPaused')
            : next && next.getTime() > Date.now()
              ? formatDateTime(locale, next.getTime())
              : t('learner.dreamSoon')}
        </span>
      </li>
    </ul>
  )
}
