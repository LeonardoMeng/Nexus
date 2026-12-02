import { useMemo, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../../i18n'
import { PlusIcon } from '../../components/Icons'
import { ImportDialog } from './ImportDialog'
import { compareSiblings } from './topics.ts'
import type { Point, StoredTopic } from './types.ts'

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
 * Topics: one page, two views. The tree is read-only — it exists to look at the
 * structure and start practice; editing happens in the table.
 */
export function TopicsPanel({
  topics,
  points,
  onPractice,
  onImport,
  onNew,
  onDelete,
}: {
  topics: StoredTopic[]
  points: Point[]
  onPractice: (topicKey: string) => void
  onImport: (points: Point[], topics: StoredTopic[]) => Promise<void>
  onNew: () => void
  onDelete: (topic: StoredTopic) => void
}): JSX.Element {
  const t = useT()
  const [view, setView] = useState<'tree' | 'table'>('tree')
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

  const renderNode = (node: Node, depth: number): JSX.Element => (
    <div key={node.topic.key}>
      <div className="topicrow" style={{ paddingLeft: 8 + depth * 16 }}>
        <span className="topicrow__title">{node.topic.path.at(-1)}</span>
        <span className="topicrow__count">{countByTopic.get(node.topic.id) ?? 0}</span>
        <button
          type="button"
          className="topicrow__action"
          onClick={() => onPractice(node.topic.key)}
        >
          {t('plugin.learn.practice')}
        </button>
      </div>
      {node.children.map((child) => renderNode(child, depth + 1))}
    </div>
  )

  return (
    <div className="plugin-page">
      <h1>{t('plugin.learn.topicsMenu')}</h1>
      <p className="plugin-page__lead">{t('plugin.learn.topicsViewLead')}</p>

      <div className="plugin-toolbar">
        <button type="button" className="plugin-button plugin-button--primary" onClick={onNew}>
          <PlusIcon size={13} /> {t('plugin.learn.newTopic')}
        </button>
        <button type="button" className="plugin-button" onClick={() => setImportOpen(true)}>
          {t('plugin.learn.importButton')}
        </button>
        <div className="segmented">
          {(['tree', 'table'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className={`segmented__item${view === mode ? ' is-active' : ''}`}
              onClick={() => setView(mode)}
            >
              {t(mode === 'tree' ? 'plugin.learn.viewTree' : 'plugin.learn.viewTable')}
            </button>
          ))}
        </div>
        <span className="plugin-count">{t('plugin.learn.topicCount', { n: topics.length })}</span>
      </div>

      {topics.length === 0 ? (
        <p className="plugin-page__meta">{t('plugin.learn.topicsEmpty')}</p>
      ) : view === 'tree' ? (
        <div className="topictree">{tree.map((node) => renderNode(node, 0))}</div>
      ) : (
        <div className="ptable__scroll">
          <table className="ptable__table">
            <thead>
              <tr>
                <th>{t('plugin.learn.colTitle')}</th>
                <th>{t('plugin.learn.colParent')}</th>
                <th>{t('plugin.learn.colLevel')}</th>
                <th>{t('plugin.learn.colPoints')}</th>
                <th aria-label="actions" />
              </tr>
            </thead>
            <tbody>
              {[...topics]
                .sort((a, b) => a.path.join('/').localeCompare(b.path.join('/')))
                .map((topic) => (
                  <tr key={topic.key}>
                    <td className="ptable__name">{topic.path.at(-1)}</td>
                    <td className="ptable__muted">
                      {topic.path.slice(0, -1).join(' / ') || '—'}
                    </td>
                    <td className="ptable__muted">H{topic.level}</td>
                    <td className="ptable__muted">{countByTopic.get(topic.id) ?? 0}</td>
                    <td>
                      <button
                        type="button"
                        className="rowaction"
                        aria-label={t('plugin.learn.delete')}
                        title={
                          hasChildren(topic)
                            ? t('plugin.learn.hasChildren')
                            : t('plugin.learn.delete')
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
