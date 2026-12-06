/**
 * Agent runtime checks: the loop, budgets and context fitting, driven by a
 * scripted fake model.
 *
 *   npm run test:agent
 */
import { runTurn } from '../apps/desktop/src/renderer/src/agent/loop.ts'
import { buildSystem, fitHistory } from '../apps/desktop/src/renderer/src/agent/context.ts'

const checks = []
const chk = (name, ok, detail = '') => checks.push([name, ok, detail])

const budget = { maxToolCallsPerTurn: 3, maxContextChars: 10000, maxTurnsPerSession: 5 }

/** A fake model that plays back scripted replies and records each request. */
function scripted(replies) {
  const requests = []
  const chat = async (request) => {
    requests.push(JSON.parse(JSON.stringify(request)))
    const next = replies.shift() ?? { content: 'done' }
    if (next.error) return { ok: false, message: { role: 'assistant', content: '', toolCalls: [] }, error: next.error }
    return { ok: true, message: { role: 'assistant', content: next.content ?? '', toolCalls: next.toolCalls ?? [] } }
  }
  return { chat, requests }
}

const echo = {
  name: 'echo',
  kind: 'read',
  description: 'echo',
  parameters: { type: 'object' },
  run: async (input) => ({ echoed: input.text }),
}
const boom = { ...echo, name: 'boom', run: async () => { throw new Error('kaput') } }

// plain answer
{
  const { chat } = scripted([{ content: 'Hello' }])
  const result = await runTurn({ system: 's', history: [], userText: 'hi', tools: [echo], budget, chat })
  chk('直接回答', result.reply === 'Hello' && result.history.length === 2)
}

// tool call, result fed back
{
  const { chat, requests } = scripted([
    { toolCalls: [{ id: 't1', name: 'echo', input: { text: 'abc' } }] },
    { content: 'Answer' },
  ])
  const result = await runTurn({ system: 's', history: [], userText: 'q', tools: [echo], budget, chat })
  const toolMsg = result.history.find((message) => message.role === 'tool')
  chk('执行工具并回传结果', toolMsg?.content === '{"echoed":"abc"}' && result.reply === 'Answer')
  chk('第二次请求带上了工具结果', requests[1].messages.some((message) => message.role === 'tool'))
  chk('工具规格发给了模型', requests[0].tools[0].name === 'echo' && !('run' in requests[0].tools[0]))
  chk('事件按顺序记录', result.events.map((event) => event.type).join(',') === 'tool,assistant')
}

// unknown tool and a throwing tool do not crash the turn
{
  const { chat } = scripted([
    { toolCalls: [{ id: 'a', name: 'nope', input: {} }, { id: 'b', name: 'boom', input: {} }] },
    { content: 'ok' },
  ])
  const result = await runTurn({ system: 's', history: [], userText: 'q', tools: [echo, boom], budget, chat })
  const tools = result.events.filter((event) => event.type === 'tool')
  chk('未知工具返回错误', tools[0].ok === false && tools[0].result.includes('Unknown tool'))
  chk('工具异常返回错误', tools[1].ok === false && tools[1].result.includes('kaput'))
  chk('出错后仍能回答', result.reply === 'ok')
}

// tool budget: calls beyond the limit are refused, the model is asked to answer
{
  const many = Array.from({ length: 5 }, (_, i) => ({ id: `c${i}`, name: 'echo', input: { text: String(i) } }))
  const { chat } = scripted([{ toolCalls: many }, { content: 'final' }])
  const result = await runTurn({ system: 's', history: [], userText: 'q', tools: [echo], budget, chat })
  const tools = result.events.filter((event) => event.type === 'tool')
  chk('超出工具预算被拒绝', tools.filter((event) => event.ok).length === 3 && tools.filter((event) => !event.ok).length === 2)
  chk('预算用完后仍得到回答', result.reply === 'final')
}

// a model that never stops calling tools is stopped
{
  const forever = Array.from({ length: 20 }, (_, i) => ({ toolCalls: [{ id: `f${i}`, name: 'echo', input: {} }] }))
  const { chat, requests } = scripted(forever)
  const result = await runTurn({ system: 's', history: [], userText: 'q', tools: [echo], budget, chat })
  chk('不停调用工具会被强制停止', result.events.at(-1).type === 'limit' && requests.length === budget.maxToolCallsPerTurn + 2)
}

// model error
{
  const { chat } = scripted([{ error: 'no key' }])
  const result = await runTurn({ system: 's', history: [], userText: 'q', tools: [], budget, chat })
  chk('模型错误变成 error 事件', result.events[0].type === 'error' && result.events[0].message === 'no key')
}

// turns per session
{
  const history = Array.from({ length: 5 }, () => [
    { role: 'user', content: 'u' },
    { role: 'assistant', content: 'a' },
  ]).flat()
  const { chat, requests } = scripted([{ content: 'x' }])
  const result = await runTurn({ system: 's', history, userText: 'q', tools: [], budget, chat })
  chk('超过对话轮数上限', result.events[0].type === 'limit' && requests.length === 0)
}

// fitHistory
{
  const long = 'x'.repeat(400)
  const messages = [
    { role: 'user', content: long },
    { role: 'assistant', content: '', toolCalls: [{ id: '1', name: 'echo', input: {} }] },
    { role: 'tool', toolCallId: '1', name: 'echo', content: long },
    { role: 'assistant', content: long },
    { role: 'user', content: 'latest' },
  ]
  const fitted = fitHistory(messages, 500)
  chk('裁剪后从用户消息开始', fitted[0].role === 'user')
  chk('总是保留最后一条用户消息', fitted.at(-1).content === 'latest')
  chk('够用时不裁剪', fitHistory(messages, 100000).length === messages.length)
}

// buildSystem
{
  const system = buildSystem({
    skill: 'SKILL',
    page: { relPath: 'a.md', title: 'A', markdown: 'y'.repeat(50000) },
    language: 'zh',
    budget,
  })
  chk('系统提示包含 skill 和页面', system.startsWith('SKILL') && system.includes('Path: a.md'))
  chk('页面按预算截断', system.length < 10000)
  chk('回复语言跟随设置', system.includes('Chinese'))
}

for (const [name, ok, detail] of checks) console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
console.log(checks.every(([, ok]) => ok) ? '\nall good' : '\nFAILED')
process.exit(checks.every(([, ok]) => ok) ? 0 : 1)
