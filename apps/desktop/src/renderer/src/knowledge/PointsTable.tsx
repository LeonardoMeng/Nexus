import { useMemo, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../i18n'
import { FilterIcon, PlusIcon, SearchIcon } from '../components/Icons'
import type { KnowledgePoint, StoredTopic } from '../learner/types.ts'

/** A point with this person's mastery of it. */
export interface PointRow extends KnowledgePoint {
  mastery: number
  /** Pieces of evidence the mastery rests on. */
  evidence: number
  lastSeenAt: string | null
}

type SortKey = 'name' | 'mastery' | 'evidence' | 'seen'

interface Filters {
  topic: string
  match: 'equals' | 'contains'
  mastery: number
  reviews: 'any' | 'never' | 'reviewed'
}

const EMPTY: Filters = { topic: '', match: 'contains', mastery: 0, reviews: 'any' }

/**
 * Database-style table: one row per point, properties as columns, filters and
 * search collapsed into the toolbar so the data gets the space.
 */
export function PointsTable({
  points,
  topics,
  onImport,
  onNew,
  onDelete,
}: {
  points: PointRow[]
  topics: StoredTopic[]
  onImport: () => void
  onNew: () => void
  onDelete: (point: PointRow) => void
}): JSX.Element {
  const t = useT()
  const [search, setSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [filters, setFilters] = useState<Filters>(EMPTY)
  const [filterOpen, setFilterOpen] = useState(false)
  const [sort, setSort] = useState<SortKey>('mastery')
  const [ascending, setAscending] = useState(true)

  const topicById = useMemo(() => new Map(topics.map((topic) => [topic.id, topic])), [topics])
  const nameById = useMemo(() => new Map(points.map((point) => [point.id, point.name])), [points])

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase()
    const filtered = points.filter((point) => {
      if (filters.topic) {
        const target = topicById.get(filters.topic)
        const haystack = point.topics
          .map((id) => topicById.get(id)?.path.join(' / ') ?? id)
          .join(' | ')
          .toLowerCase()
        const needle = (target?.path.join(' / ') ?? filters.topic).toLowerCase()
        if (filters.match === 'equals' ? !point.topics.includes(filters.topic) : !haystack.includes(needle)) {
          return false
        }
      }
      if (filters.mastery > 0 && point.mastery < filters.mastery) return false
      if (filters.reviews === 'never' && point.evidence > 0) return false
      if (filters.reviews === 'reviewed' && point.evidence === 0) return false
      if (!query) return true
      return (
        point.name.toLowerCase().includes(query) ||
        point.statement.toLowerCase().includes(query) ||
        point.aliases.some((alias) => alias.toLowerCase().includes(query))
      )
    })

    const sorted = [...filtered].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name)
      if (sort === 'evidence') return a.evidence - b.evidence
      if (sort === 'seen') return (a.lastSeenAt ?? '').localeCompare(b.lastSeenAt ?? '')
      return a.mastery - b.mastery
    })
    return ascending ? sorted : sorted.reverse()
  }, [points, search, filters, sort, ascending, topicById])

  const active = filters.topic !== '' || filters.mastery > 0 || filters.reviews !== 'any'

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
        <button type="button" className="plugin-button plugin-button--primary" onClick={onNew}>
          <PlusIcon size={13} /> {t('knowledge.newPoint')}
        </button>
        <button type="button" className="plugin-button" onClick={onImport}>
          {t('knowledge.importButton')}
        </button>

        <button
          type="button"
          className={`iconbtn iconbtn--sm${searchOpen ? ' is-active' : ''}`}
          aria-label={t('knowledge.search')}
          onClick={() => setSearchOpen(!searchOpen)}
        >
          <SearchIcon size={15} />
        </button>
        {searchOpen && (
          <input
            className="plugin-input ptable__search"
            autoFocus
            placeholder={t('knowledge.search')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        )}

        <div className="ptable__filterwrap">
          <button
            type="button"
            className={`iconbtn iconbtn--sm${filterOpen || active ? ' is-active' : ''}`}
            aria-label={t('knowledge.filter')}
            onClick={() => setFilterOpen(!filterOpen)}
          >
            <FilterIcon size={15} />
          </button>
          {filterOpen && (
            <div className="filterpanel">
              <label className="filterpanel__row">
                <span>{t('knowledge.filterTopic')}</span>
                <select
                  className="plugin-select"
                  value={filters.topic}
                  onChange={(event) => setFilters({ ...filters, topic: event.target.value })}
                >
                  <option value="">{t('knowledge.allTopics')}</option>
                  {topics.map((topic) => (
                    <option key={topic.id} value={topic.id}>
                      {topic.path.join(' / ')}
                    </option>
                  ))}
                </select>
              </label>
              <label className="filterpanel__row">
                <span>{t('knowledge.filterMatch')}</span>
                <select
                  className="plugin-select"
                  value={filters.match}
                  onChange={(event) =>
                    setFilters({ ...filters, match: event.target.value as Filters['match'] })
                  }
                >
                  <option value="contains">{t('knowledge.matchContains')}</option>
                  <option value="equals">{t('knowledge.matchEquals')}</option>
                </select>
              </label>
              <label className="filterpanel__row">
                <span>{t('knowledge.filterMastery')}</span>
                <input
                  className="plugin-input"
                  type="number"
                  min={0}
                  max={100}
                  step={10}
                  value={Math.round(filters.mastery * 100)}
                  onChange={(event) =>
                    setFilters({ ...filters, mastery: Number(event.target.value) / 100 })
                  }
                />
              </label>
              <label className="filterpanel__row">
                <span>{t('knowledge.filterReviews')}</span>
                <select
                  className="plugin-select"
                  value={filters.reviews}
                  onChange={(event) =>
                    setFilters({ ...filters, reviews: event.target.value as Filters['reviews'] })
                  }
                >
                  <option value="any">{t('knowledge.anyReviews')}</option>
                  <option value="never">{t('knowledge.neverReviewed')}</option>
                  <option value="reviewed">{t('knowledge.reviewed')}</option>
                </select>
              </label>
              <div className="filterpanel__foot">
                <button
                  type="button"
                  className="plugin-button"
                  onClick={() => {
                    setFilters(EMPTY)
                    setFilterOpen(false)
                  }}
                >
                  {t('knowledge.clearFilters')}
                </button>
              </div>
            </div>
          )}
        </div>

        <span className="plugin-count">{t('knowledge.count', { n: rows.length })}</span>
      </div>

      {rows.length === 0 ? (
        <p className="plugin-page__meta">{t('knowledge.empty')}</p>
      ) : (
        <div className="ptable__scroll">
          <table className="ptable__table">
            <thead>
              <tr>
                {header('name', t('knowledge.colName'))}
                <th>{t('knowledge.colTopics')}</th>
                <th>{t('knowledge.colStatement')}</th>
                <th>{t('knowledge.colPrerequisites')}</th>
                {header('mastery', t('knowledge.colMastery'))}
                {header('evidence', t('knowledge.colReviews'))}
                {header('seen', t('knowledge.colLastSeen'))}
                <th aria-label="actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((point) => (
                <tr key={point.id}>
                  <td className="ptable__name">{point.name}</td>
                  <td>
                    <div className="ptable__chips">
                      {point.topics.length === 0 ? (
                        <span className="ptable__muted">—</span>
                      ) : (
                        point.topics.map((id) => (
                          <span key={id} className="chip">
                            {topicById.get(id)?.path.at(-1) ?? id.split('/').pop()}
                          </span>
                        ))
                      )}
                    </div>
                  </td>
                  <td className="ptable__statement">{point.statement}</td>
                  <td>
                    <div className="ptable__chips">
                      {(point.prerequisites ?? []).length === 0 ? (
                        <span className="ptable__muted">—</span>
                      ) : (
                        (point.prerequisites ?? []).map((id) => (
                          <span key={id} className="chip">
                            {nameById.get(id) ?? id}
                          </span>
                        ))
                      )}
                    </div>
                  </td>
                  <td>
                    <span className={`mastery${point.mastery >= 0.7 ? ' is-high' : ''}`}>
                      {Math.round(point.mastery * 100)}%
                    </span>
                  </td>
                  <td className="ptable__muted">{point.evidence}</td>
                  <td className="ptable__muted">
                    {point.lastSeenAt ? point.lastSeenAt.slice(0, 10) : t('knowledge.never')}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="rowaction"
                      aria-label={t('knowledge.delete')}
                      onClick={(event) => {
                        event.stopPropagation()
                        onDelete(point)
                      }}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
