import { fitHistory } from './context.ts'
import type { AgentBudget, AgentEvent, AgentTool, ChatFn, ChatMessage } from './types.ts'

export interface TurnInput {
  system: string
  /** The conversation so far (not including `userText`). */
  history: ChatMessage[]
  userText: string
  tools: AgentTool[]
  budget: AgentBudget
  chat: ChatFn
  /** Called as each event happens, so the UI can show progress. */
  onEvent?: (event: AgentEvent) => void
}

export interface TurnResult {
  history: ChatMessage[]
  events: AgentEvent[]
  /** The final answer, or '' when the turn ended on an error or a limit. */
  reply: string
}

/** Longest a tool result may be when sent back to the model. */
const MAX_TOOL_RESULT = 8000

/**
 * Answer one message: ask the model, run the tools it calls, feed the results
 * back, repeat until it answers in words.
 *
 * Two limits keep it bounded: tool calls per message (after which each call is
 * answered with "budget reached", asking the model to answer), and a hard cap
 * on model requests so a model that keeps calling tools still stops.
 */
export async function runTurn(input: TurnInput): Promise<TurnResult> {
  const { system, tools, budget, chat } = input
  const events: AgentEvent[] = []
  const emit = (event: AgentEvent) => {
    events.push(event)
    input.onEvent?.(event)
  }

  const userTurns = input.history.filter((message) => message.role === 'user').length
  if (userTurns >= budget.maxTurnsPerSession) {
    emit({
      type: 'limit',
      message: `This conversation reached ${budget.maxTurnsPerSession} messages. Start a new one.`,
    })
    return { history: input.history, events, reply: '' }
  }

  const history: ChatMessage[] = [...input.history, { role: 'user', content: input.userText }]
  const specs = tools.map(({ name, description, parameters }) => ({ name, description, parameters }))
  const byName = new Map(tools.map((tool) => [tool.name, tool]))
  let calls = 0
  const maxRequests = budget.maxToolCallsPerTurn + 2

  for (let request = 0; request < maxRequests; request += 1) {
    const reply = await chat({
      system,
      messages: fitHistory(history, Math.max(0, budget.maxContextChars - system.length)),
      tools: specs,
    })
    if (!reply.ok) {
      emit({ type: 'error', message: reply.error ?? 'model unavailable' })
      return { history, events, reply: '' }
    }

    const message = reply.message
    history.push({
      role: 'assistant',
      content: message.content,
      ...(message.toolCalls.length ? { toolCalls: message.toolCalls } : {}),
    })

    if (message.toolCalls.length === 0) {
      emit({ type: 'assistant', text: message.content })
      return { history, events, reply: message.content }
    }
    if (message.content.trim()) emit({ type: 'assistant', text: message.content })

    for (const call of message.toolCalls) {
      let ok = true
      let result: string
      const tool = byName.get(call.name)
      if (calls >= budget.maxToolCallsPerTurn) {
        ok = false
        result = 'Tool budget for this message is used up. Answer with what you have.'
      } else if (!tool) {
        ok = false
        result = `Unknown tool: ${call.name}`
      } else {
        calls += 1
        try {
          const value = await tool.run(call.input)
          result = typeof value === 'string' ? value : JSON.stringify(value)
        } catch (error) {
          ok = false
          result = `Error: ${error instanceof Error ? error.message : String(error)}`
        }
      }
      if (result.length > MAX_TOOL_RESULT) {
        result = `${result.slice(0, MAX_TOOL_RESULT)}…[truncated]`
      }
      emit({ type: 'tool', call, ok, result })
      history.push({ role: 'tool', toolCallId: call.id, name: call.name, content: result })
    }
  }

  emit({ type: 'limit', message: 'The agent kept calling tools without answering; stopped.' })
  return { history, events, reply: '' }
}
