import { useMemo, useState } from 'react'
import type { JSX, ReactNode } from 'react'
import { useT } from '../../i18n'
import { isDue } from './scoring.ts'
import { compareSiblings } from './topics.ts'
import type { Point, ReviewLog, StoredTopic } from './types.ts'

interface Node {
  topic: StoredTopic
  children: Node[]
}

function toTree(topics: StoredTopic[]): Node[] {
  const nodes = new Map<string, Node>()
  for (const topic of topics) nodes.set(topic.key, { topic, children: [] })
  const roots: Node[] = []
  for (const node of nodes.values()) {
    const parent = nodes.get(node.topic.path.slice(0, -1).join('/'))
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  const sort = (list: Node[]): void => {
    list.sort((a, b) => compareSiblings(a.topic, b.topic))
    list.forEach((node) => sort(node.children))
  }
  sort(roots)
  return roots
}

const inScope = (point: Point, key: string | null): boolean =>
  key === null || point.topics.some((id) => id === key || id.startsWith(`${key}/`))

/** Whole-day distance between two dates, in the local timezone. */
function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

function streakOf(logs: ReviewLog[]): number {
  const days = new Set(logs.map((log) => dayKey(new Date(log.at))))
  let streak = 0
  const cursor = new Date()
  // Today counts only if something was reviewed; otherwise start from yesterday.
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1)
  while (days.has(dayKey(cursor))) {
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}

/**
 * Progress at a glance. The topic tree doubles as the filter: selecting a row
 * narrows every number above it to that subtree.
 */
export function DashboardPanel({
  points,
  topics,
  logs,
  notice,
}: {
  points: Point[]
  topics: StoredTopic[]
  logs: ReviewLog[]
  /** Shown under the title (e.g. other people's records to inherit). */
  notice?: ReactNode
}): JSX.Element {
  const t = useT()
  const [selected, setSelected] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})

  const scoped = useMemo(() => points.filter((point) => inScope(point, selected)), [points, selected])
  const now = Date.now()

  const dueCount = useMemo(
    () => scoped.filter((point) => isDue(point, now)).length,
    [scoped, now],
  )
  const mastered = scoped.filter((point) => point.mastery >= 0.7).length
  const masteredShare = scoped.length === 0 ? 0 : Math.round((mastered / scoped.length) * 100)
  const recent = useMemo(
    () => logs.filter((log) => scoped.some((point) => point.id === log.pointId)),
    [logs, scoped],
  )
  const average =
    recent.length === 0 ? 0 : recent.reduce((sum, log) => sum + log.score, 0) / recent.length
  const streak = useMemo(() => streakOf(logs), [logs])

  const weakest = useMemo(
    () =>
      [...scoped]
        .filter((point) => point.statement.trim().length > 0)
        .sort((a, b) => a.mastery - b.mastery || a.reviews - b.reviews)
        .slice(0, 6),
    [scoped],
  )

  const masteryOf = (key: string): number => {
    const list = points.filter((point) => inScope(point, key))
    if (list.length === 0) return 0
    return Math.round((list.reduce((sum, point) => sum + point.mastery, 0) / list.length) * 100)
  }

  const renderNode = (node: Node, level: number): JSX.Element => {
    const hasChildren = node.children.length > 0
    const isCollapsed = collapsed[node.topic.key] ?? level >= 3
    const value = masteryOf(node.topic.id)
    return (
      <div key={node.topic.key}>
        <div
          className={`dashrow${selected === node.topic.id ? ' is-selected' : ''}`}
          data-level={level + 1}
          onClick={() => setSelected(selected === node.topic.id ? null : node.topic.id)}
        >
          <button
            type="button"
            className={`dashrow__toggle${hasChildren ? '' : ' is-empty'}`}
            aria-label={isCollapsed ? t('plugin.learn.expand') : t('plugin.learn.collapse')}
            onClick={(event) => {
              event.stopPropagation()
              if (!hasChildren) return
              setCollapsed({ ...collapsed, [node.topic.key]: !isCollapsed })
            }}
          >
            {hasChildren ? (isCollapsed ? '▸' : '▾') : ''}
          </button>
          <span className="dashrow__title">{node.topic.path.at(-1)}</span>
          <span className="dashrow__bar">
            <i style={{ width: `${value}%` }} />
          </span>
          <span className="dashrow__value">{value}%</span>
        </div>
        {!isCollapsed &&
          node.children.map((child) => renderNode(child, level + 1))}
      </div>
    )
  }

  return (
    <div className="plugin-page">
      <h1>{t('plugin.learn.dashboard')}</h1>
      {notice}
      <p className="plugin-page__lead">
        {selected
          ? t('plugin.learn.scopedTo', {
              topic: topics.find((topic) => topic.id === selected)?.path.join(' / ') ?? selected,
            })
          : t('plugin.learn.dashboardLead')}
      </p>

      <div className="dashstats">
        <div className="dashstat">
          <span className="dashstat__value">{dueCount}</span>
          <span className="dashstat__label">{t('plugin.learn.dueToday')}</span>
        </div>
        <div className="dashstat">
          <span className="dashstat__value">{masteredShare}%</span>
          <span className="dashstat__label">{t('plugin.learn.masteredShare')}</span>
        </div>
        <div className="dashstat">
          <span className="dashstat__value">{streak}</span>
          <span className="dashstat__label">{t('plugin.learn.streak')}</span>
        </div>
        <div className="dashstat">
          <span className="dashstat__value">{recent.length === 0 ? '—' : average.toFixed(1)}</span>
          <span className="dashstat__label">{t('plugin.learn.avgScore')}</span>
        </div>
      </div>

      <div className="dashgrid">
        <section className="dashcard">
          <h2 className="dashcard__title">{t('plugin.learn.masteryByTopic')}</h2>
          {topics.length === 0 ? (
            <p className="plugin-page__meta">{t('plugin.learn.topicsEmpty')}</p>
          ) : (
            <div className="dashtree">{toTree(topics).map((node) => renderNode(node, 0))}</div>
          )}
        </section>

        <section className="dashcard">
          <h2 className="dashcard__title">
            {t('plugin.learn.weakest', { n: scoped.length })}
          </h2>
          {weakest.length === 0 ? (
            <p className="plugin-page__meta">{t('plugin.learn.empty')}</p>
          ) : (
            <ul className="weaklist">
              {weakest.map((point) => (
                <li key={point.id} className="weaklist__item">
                  <span className="weaklist__name">{point.name}</span>
                  <span className="weaklist__value">{Math.round(point.mastery * 100)}%</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
