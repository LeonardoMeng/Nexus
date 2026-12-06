import { useMemo, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../i18n'
import { PlusIcon } from '../components/Icons'
import { ImportDialog } from './ImportDialog'
import { compareSiblings } from '../learner/topics.ts'
import type { KnowledgePoint, StoredTopic } from '../learner/types.ts'

/** Something a plugin offers on a topic (Learn: practise it). */
export interface TopicAction {
  id: string
  label: string
  run: (topic: StoredTopic) => void
}

interface Node {
  topic: StoredTopic
  children: Node[]
}

/** Rebuild the tree from the stored paths (a parent may arrive after its child). */
function toTree(topics: StoredTopic[]): Node[] {
  const nodes = new Map<string, Node>()
  for (const topic of topics) nodes.set(topic.key, { topic, children: [] })

  const roots: Node[] = []
  for (const node of nodes.values()) {
    const parentPath = node.topic.path.slice(0, -1).join('/')
    const parent = parentPath ? nodes.get(parentPath) : undefined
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

/**
 * Topics: one page, two views. The tree is read-only — it shows the structure
 * and what plugins offer on each topic; editing happens in the table.
 */
export function TopicsPanel({
  topics,
  points,
  actions,
  onImport,
  onNew,
  onDelete,
}: {
  topics: StoredTopic[]
  points: KnowledgePoint[]
  actions: TopicAction[]
  onImport: (points: KnowledgePoint[], topics: StoredTopic[]) => Promise<void>
  onNew: () => void
  onDelete: (topic: StoredTopic) => void
}): JSX.Element {
  const t = useT()
  const [view, setView] = useState<'tree' | 'table'>('tree')
  const [sortKey, setSortKey] = useState<'order' | 'title' | 'parent' | 'level' | 'points'>('order')
  const [ascending, setAscending] = useState(true)
  const [importOpen, setImportOpen] = useState(false)

  const tree = useMemo(() => toTree(topics), [topics])
  /** A topic with children is a parent: it stays until its children are gone. */
  const hasChildren = useMemo(() => {
    const keys = new Set(topics.map((topic) => topic.key))
    return (topic: StoredTopic): boolean =>
      topics.some((other) => other.key !== topic.key && other.key.startsWith(`${topic.key}/`)) ||
      [...keys].some((key) => key.startsWith(`${topic.key}/`))
  }, [topics])

  const countByTopic = useMemo(() => {
    const byId = new Map<string, number>()
    for (const point of points) {
      for (const id of point.topics) byId.set(id, (byId.get(id) ?? 0) + 1)
    }
    return byId
  }, [points])

  const parentOf = (topic: StoredTopic): string => topic.path.slice(0, -1).join(' / ')

  const sortedRows = useMemo(() => {
    const value = (topic: StoredTopic): string | number => {
      if (sortKey === 'order') return topic.order ?? Number.MAX_SAFE_INTEGER
      if (sortKey === 'title') return (topic.path.at(-1) ?? '').toLowerCase()
      if (sortKey === 'parent') return parentOf(topic).toLowerCase()
      if (sortKey === 'level') return topic.level
      return countByTopic.get(topic.id) ?? 0
    }
    const rows = [...topics].sort((a, b) => {
      const left = value(a)
      const right = value(b)
      if (typeof left === 'number' && typeof right === 'number') return left - right
      return String(left).localeCompare(String(right))
    })
    return ascending ? rows : rows.reverse()
  }, [topics, sortKey, ascending, countByTopic])

  const header = (key: typeof sortKey, label: string): JSX.Element => (
    <th
      className={sortKey === key ? 'is-sorted' : ''}
      onClick={() => {
        if (sortKey === key) setAscending(!ascending)
        else {
          setSortKey(key)
          setAscending(true)
        }
      }}
    >
      {label}
    </th>
  )

  const renderNode = (node: Node, depth: number): JSX.Element => (
    <div key={node.topic.key}>
      <div className="topicrow" style={{ paddingLeft: 8 + depth * 16 }}>
        <span className="topicrow__title">{node.topic.path.at(-1)}</span>
        <span className="topicrow__count">{countByTopic.get(node.topic.id) ?? 0}</span>
        {actions.map((action) => (
          <button
            key={action.id}
            type="button"
            className="topicrow__action"
            onClick={() => action.run(node.topic)}
          >
            {action.label}
          </button>
        ))}
      </div>
      {node.children.map((child) => renderNode(child, depth + 1))}
    </div>
  )

  return (
    <div className="plugin-page">
      <h1>{t('knowledge.topics')}</h1>
      <p className="plugin-page__lead">{t('knowledge.topicsViewLead')}</p>

      <div className="plugin-toolbar">
        <button type="button" className="plugin-button plugin-button--primary" onClick={onNew}>
          <PlusIcon size={13} /> {t('knowledge.newTopic')}
        </button>
        <button type="button" className="plugin-button" onClick={() => setImportOpen(true)}>
          {t('knowledge.importButton')}
        </button>
        <div className="segmented">
          {(['tree', 'table'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className={`segmented__item${view === mode ? ' is-active' : ''}`}
              onClick={() => setView(mode)}
            >
              {t(mode === 'tree' ? 'knowledge.viewTree' : 'knowledge.viewTable')}
            </button>
          ))}
        </div>
        <span className="plugin-count">{t('knowledge.topicCount', { n: topics.length })}</span>
      </div>

      {topics.length === 0 ? (
        <p className="plugin-page__meta">{t('knowledge.topicsEmpty')}</p>
      ) : view === 'tree' ? (
        <div className="topictree">{tree.map((node) => renderNode(node, 0))}</div>
      ) : (
        <div className="ptable__scroll">
          <table className="ptable__table">
            <thead>
              <tr>
                {header('title', t('knowledge.colTitle'))}
                {header('parent', t('knowledge.colParent'))}
                {header('order', t('knowledge.colOrder'))}
                {header('level', t('knowledge.colLevel'))}
                {header('points', t('knowledge.colPoints'))}
                <th aria-label="actions" />
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((topic) => (
                  <tr key={topic.key}>
                    <td className="ptable__name">{topic.path.at(-1)}</td>
                    <td className="ptable__muted">{parentOf(topic) || '—'}</td>
                    <td className="ptable__muted">{topic.order ?? '—'}</td>
                    <td className="ptable__muted">H{topic.level}</td>
                    <td className="ptable__muted">{countByTopic.get(topic.id) ?? 0}</td>
                    <td>
                      <button
                        type="button"
                        className="rowaction"
                        aria-label={t('knowledge.delete')}
                        title={
                          hasChildren(topic)
                            ? t('knowledge.hasChildren')
                            : t('knowledge.delete')
                        }
                        disabled={hasChildren(topic)}
                        onClick={() => onDelete(topic)}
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

      {importOpen && (
        <ImportDialog
          existing={points}
          existingTopics={topics}
          onClose={() => setImportOpen(false)}
          onConfirm={onImport}
        />
      )}
    </div>
  )
}
