import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import { useT } from '../i18n'
import type { AgentTool, ProposalView } from '../agent/types.ts'
import { renderChatMarkdown } from '../agent/markdown.ts'

/**
 * A suggestion from the agent (a `propose` tool call): what would change and
 * why, with Accept and Dismiss. Nothing changes until Accept.
 */
export function ProposalCard({
  tool,
  input,
  decision,
  onDecide,
}: {
  tool: AgentTool
  input: Record<string, unknown>
  decision?: 'accepted' | 'dismissed'
  onDecide: (decision: 'accepted' | 'dismissed') => Promise<void>
}): JSX.Element | null {
  const t = useT()
  const [view, setView] = useState<ProposalView | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    tool.proposal
      ?.view(input)
      .then((next) => live && setView(next))
      .catch((cause: unknown) => live && setError(cause instanceof Error ? cause.message : String(cause)))
    return () => {
      live = false
    }
  }, [tool, input])

  const decide = async (next: 'accepted' | 'dismissed'): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      await onDecide(next)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  if (!view && !error) return null

  return (
    <div className={`proposal${decision ? ` is-${decision}` : ''}`}>
      <div className="proposal__head">
        <span className="proposal__kind">{t(tool.name === 'propose_progress' ? 'chat.proposalProgress' : tool.name === 'propose_point' || tool.name === 'propose_import' ? 'chat.proposalPoint' : tool.name === 'propose_questions' ? 'chat.proposalQuestions' : 'chat.proposalNote')}</span>
        {view && <span className="proposal__title">{view.title}</span>}
      </div>
      {view?.reason && <p className="proposal__reason">{view.reason}</p>}
      {view?.markdown && (
        <div
          className="proposal__body chatmd"
          // Escaped and link-filtered in renderChatMarkdown.
          dangerouslySetInnerHTML={{ __html: renderChatMarkdown(view.markdown) }}
        />
      )}
      {error && <p className="proposal__error">{error}</p>}
      <div className="proposal__actions">
        {decision ? (
          <span className="proposal__state">
            {t(decision === 'accepted' ? 'chat.proposalAccepted' : 'chat.proposalDismissed')}
          </span>
        ) : (
          <>
            <button
              type="button"
              className="plugin-button plugin-button--primary"
              disabled={busy || !view}
              onClick={() => void decide('accepted')}
            >
              {t('chat.proposalAccept')}
            </button>
            <button type="button" className="plugin-button" disabled={busy} onClick={() => void decide('dismissed')}>
              {t('chat.proposalDismiss')}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
