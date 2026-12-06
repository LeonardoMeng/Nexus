import { useCallback, useEffect, useMemo, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../i18n'
import { useApp } from '../store'
import { learner } from '../learner/host.ts'
import type { KnowledgePoint, Mastery, StoredTopic } from '../learner/types.ts'
import { PLUGINS } from '../plugins/registry'
import { PointsTable, type PointRow } from './PointsTable'
import { TopicsPanel, type TopicAction } from './TopicsPanel'
import { ImportDialog } from './ImportDialog'
import { PointDialog, TopicDialog } from './Dialogs'

/**
 * The harness's knowledge pages (Chat → Knowledge points / Topics): what there
 * is to know in this workspace and how well you know it. Any plugin or agent
 * reads and adds to the same points through the learner API.
 */
export function KnowledgeView({ page }: { page: 'points' | 'topics' }): JSX.Element {
  const t = useT()
  const root = useApp((state) => state.root)
  const api = useMemo(() => learner().api('nexus'), [root])
  const [points, setPoints] = useState<KnowledgePoint[]>([])
  const [topics, setTopics] = useState<StoredTopic[]>([])
  const [mastery, setMastery] = useState<Record<string, Mastery>>({})
  const [dialog, setDialog] = useState<'point' | 'topic' | 'import' | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    const [nextPoints, nextTopics, nextMastery] = await Promise.all([
      api.points.list(),
      api.topics.list(),
      api.state(),
    ])
    setPoints(nextPoints)
    setTopics(nextTopics)
    setMastery(nextMastery)
  }, [api])

  useEffect(() => {
    void reload()
    return api.onChange(() => void reload())
  }, [api, reload])

  const rows = useMemo<PointRow[]>(
    () =>
      points.map((point) => {
        const state = mastery[point.id]
        return {
          ...point,
          mastery: state?.mastery ?? 0,
          evidence: state?.evidence ?? 0,
          lastSeenAt: state?.lastSeenAt ?? null,
        }
      }),
    [points, mastery],
  )

  // What installed plugins offer on a topic (Learn: practise it).
  const actions = useMemo<TopicAction[]>(
    () =>
      PLUGINS.flatMap((plugin) =>
        (plugin.topicActions ?? []).map((action) => ({
          id: `${plugin.id}:${action.id}`,
          label: t(action.labelKey),
          run: (topic: StoredTopic) => useApp.getState().openPlugin(plugin.id, action.screen, { topic: topic.id }),
        })),
      ),
    [t],
  )

  const importBoth = async (nextPoints: KnowledgePoint[], nextTopics: StoredTopic[]): Promise<void> => {
    if (nextTopics.length > 0) await api.topics.upsert(nextTopics)
    if (nextPoints.length > 0) await api.points.upsert(nextPoints)
  }

  return (
    <>
      {page === 'points' ? (
        <div className="plugin-page">
          <h1>{t('knowledge.points')}</h1>
          <p className="plugin-page__lead">{t('knowledge.pointsLead')}</p>
          <PointsTable
            points={rows}
            topics={topics}
            onImport={() => setDialog('import')}
            onNew={() => setDialog('point')}
            onDelete={(point) => {
              if (!window.confirm(t('knowledge.confirmDeletePoint', { name: point.name }))) return
              void api.points.remove(point.id)
            }}
          />
        </div>
      ) : (
        <TopicsPanel
          topics={topics}
          points={points}
          actions={actions}
          onNew={() => setDialog('topic')}
          onImport={importBoth}
          onDelete={(topic) => {
            const name = topic.path.at(-1) ?? topic.key
            if (topics.some((other) => other.key.startsWith(`${topic.key}/`))) {
              window.alert(t('knowledge.hasChildren'))
              return
            }
            if (!window.confirm(t('knowledge.confirmDeleteTopic', { name }))) return
            void api.topics.remove(topic.key)
          }}
        />
      )}

      {dialog === 'point' && (
        <PointDialog
          topics={topics}
          points={points}
          onClose={() => setDialog(null)}
          onSave={async (point) => {
            await api.points.upsert([point])
          }}
        />
      )}
      {dialog === 'topic' && (
        <TopicDialog
          topics={topics}
          onClose={() => setDialog(null)}
          onSave={async (topic) => {
            await api.topics.upsert([topic])
          }}
        />
      )}
      {dialog === 'import' && (
        <ImportDialog
          existing={points}
          existingTopics={topics}
          onClose={() => setDialog(null)}
          onConfirm={importBoth}
        />
      )}
    </>
  )
}
