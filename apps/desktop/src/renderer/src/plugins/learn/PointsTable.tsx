import { useMemo, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../../i18n'
import type { Point } from './types.ts'
import type { Topic } from './topics.ts'

type SortKey = 'name' | 'mastery' | 'reviews' | 'due'

/**
 * Table view of the knowledge points, modelled on a Heptabase database: one row
 * per point, properties as columns, a filter bar on top.
 */
export function PointsTable({
  points,
  topics,
  onEdit,
}: {
  points: Point[]
  topics: Topic[]
  onEdit?: (point: Point) => void
}): JSX.Element {
  const t = useT()
  const [search, setSearch] = useState('')
  const [topicFilter, setTopicFilter] = useState('')
  const [sort, setSort] = useState<SortKey>('mastery')
  const [ascending, setAscending] = useState(true)

  const topicTitle = useMemo(
    () => new Map(topics.map((topic) => [topic.id, topic.title])),
    [topics],
  )

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase()
    const filtered = points.filter((point) => {
      if (topicFilter && !point.topics.includes(topicFilter)) return false
      if (!query) return true
      return (
        point.name.toLowerCase().includes(query) ||
        point.statement.toLowerCase().includes(query) ||
        point.aliases.some((alias) => alias.toLowerCase().includes(query))
      )
    })

    const sorted = [...filtered].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name)
      if (sort === 'reviews') return a.reviews - b.reviews
      if (sort === 'due') return (a.dueAt ?? '').localeCompare(b.dueAt ?? '')
      return a.mastery - b.mastery
    })
    return ascending ? sorted : sorted.reverse()
  }, [points, search, topicFilter, sort, ascending])

  const header = (key: SortKey, label: string) => (
    <th
      className={sort === key ? 'is-sorted' : ''}
      onClick={() => {
        if (sort === key) setAscending(!ascending)
        else {
          setSort(key)
          setAscending(true)
        }
      }}
    >
      {label}
    </th>
  )

  return (
    <div className="ptable">
      <div className="ptable__bar">
        <input
          className="plugin-input"
          placeholder={t('plugin.learn.search')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select
          className="plugin-select"
          value={topicFilter}
          onChange={(event) => setTopicFilter(event.target.value)}
        >
          <option value="">{t('plugin.learn.allTopics')}</option>
          {topics.map((topic) => (
            <option key={topic.id} value={topic.id}>
              {topic.path.join(' / ')}
            </option>
          ))}
        </select>
        <span className="plugin-count">{t('plugin.learn.count', { n: rows.length })}</span>
      </div>

      {rows.length === 0 ? (
        <p className="plugin-page__meta">{t('plugin.learn.empty')}</p>
      ) : (
        <table className="ptable__table">
          <thead>
            <tr>
              {header('name', t('plugin.learn.colName'))}
              <th>{t('plugin.learn.colTopics')}</th>
              <th>{t('plugin.learn.colStatement')}</th>
              {header('mastery', t('plugin.learn.colMastery'))}
              {header('reviews', t('plugin.learn.colReviews'))}
              {header('due', t('plugin.learn.colDue'))}
            </tr>
          </thead>
          <tbody>
            {rows.map((point) => (
              <tr
                key={point.id}
                onClick={() => onEdit?.(point)}
                className={onEdit ? 'is-clickable' : ''}
              >
                <td className="ptable__name">{point.name}</td>
                <td>
                  <div className="ptable__chips">
                    {point.topics.length === 0 ? (
                      <span className="ptable__muted">—</span>
                    ) : (
                      point.topics.map((id) => (
                        <span key={id} className="chip">
                          {topicTitle.get(id) ?? id.split('/').pop()}
                        </span>
                      ))
                    )}
                  </div>
                </td>
                <td className="ptable__statement">{point.statement}</td>
                <td>
                  <span className={`mastery${point.mastery >= 0.7 ? ' is-high' : ''}`}>
                    {Math.round(point.mastery * 100)}%
                  </span>
                </td>
                <td className="ptable__muted">{point.reviews}</td>
                <td className="ptable__muted">
                  {point.dueAt ? point.dueAt.slice(0, 10) : t('plugin.learn.never')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
