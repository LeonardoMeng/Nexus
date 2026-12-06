import { app, safeStorage } from 'electron'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  DEFAULT_BUDGET,
  type AgentBudget,
  type ChatMessage,
  type ChatReply,
  type ChatRequest,
  type ToolCall,
} from '../shared/agent'

/**
 * Model settings: provider, model, key (and, for the harness, a budget).
 *
 * Two independent sets: the harness's in `~/.nexus/agent/config.json` and the
 * Learn plugin's in `~/.nexus/.learn/config.json`. Both belong to this
 * machine — never the workspace, where a commit would publish the key. Keys
 * are encrypted with the OS keychain (`safeStorage`).
 */
export type LlmProvider = 'deepseek' | 'openai' | 'anthropic' | 'google'

export interface LlmConfig {
  provider: LlmProvider
  model: string
  /** Whether a key is stored; the key itself never leaves the main process. */
  hasKey: boolean
  budget: AgentBudget
}

interface StoredConfig {
  provider?: LlmProvider
  model?: string
  apiKey?: string
  budget?: Partial<AgentBudget>
}

const DEFAULT_MODEL: Record<LlmProvider, string> = {
  deepseek: 'deepseek-chat',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  google: 'gemini-2.0-flash',
}

/**
 * Whose settings: the harness (Chat and every agent) or the Learn plugin
 * (grading). They are separate on purpose — a plugin talks to the harness but
 * does not share its settings.
 */
export type LlmScope = 'agent' | 'learn'

function configDir(scope: LlmScope): string {
  return scope === 'agent' ? join(homedir(), '.nexus', 'agent') : join(homedir(), '.nexus', '.learn')
}

function configPath(scope: LlmScope): string {
  return join(configDir(scope), 'config.json')
}

async function readStored(scope: LlmScope): Promise<StoredConfig> {
  try {
    return JSON.parse(await readFile(configPath(scope), 'utf8')) as StoredConfig
  } catch {
    // The harness had no settings of its own before: start it from a one-time
    // copy of Learn's, so an existing key keeps working. After that they are
    // independent files.
    if (scope === 'agent') {
      try {
        const raw = await readFile(configPath('learn'), 'utf8')
        await mkdir(configDir('agent'), { recursive: true })
        await writeFile(configPath('agent'), raw, { mode: 0o600 })
        return JSON.parse(raw) as StoredConfig
      } catch {
        return {}
      }
    }
    return {}
  }
}

function decrypt(value: string | undefined): string | null {
  if (!value) return null
  try {
    if (!safeStorage.isEncryptionAvailable()) return null
    return safeStorage.decryptString(Buffer.from(value, 'base64'))
  } catch {
    return null
  }
}

function clampBudget(budget: Partial<AgentBudget> | undefined): AgentBudget {
  const pick = (value: unknown, fallback: number, min: number, max: number) =>
    typeof value === 'number' && Number.isFinite(value)
      ? Math.min(max, Math.max(min, Math.round(value)))
      : fallback
  return {
    maxToolCallsPerTurn: pick(budget?.maxToolCallsPerTurn, DEFAULT_BUDGET.maxToolCallsPerTurn, 1, 50),
    maxContextChars: pick(budget?.maxContextChars, DEFAULT_BUDGET.maxContextChars, 2000, 400000),
    maxTurnsPerSession: pick(budget?.maxTurnsPerSession, DEFAULT_BUDGET.maxTurnsPerSession, 1, 500),
  }
}

export async function readLlmConfig(scope: LlmScope): Promise<LlmConfig> {
  const stored = await readStored(scope)
  const provider = stored.provider ?? 'deepseek'
  return {
    provider,
    model: stored.model ?? DEFAULT_MODEL[provider],
    hasKey: decrypt(stored.apiKey) !== null,
    budget: clampBudget(stored.budget),
  }
}

export async function writeLlmConfig(
  scope: LlmScope,
  patch: {
  provider?: LlmProvider
  model?: string
  apiKey?: string
  budget?: Partial<AgentBudget>
  },
): Promise<LlmConfig> {
  const stored = await readStored(scope)
  const provider = patch.provider ?? stored.provider ?? 'deepseek'
  const next: StoredConfig = {
    provider,
    model: patch.model ?? stored.model ?? DEFAULT_MODEL[provider],
    apiKey: stored.apiKey,
    budget: clampBudget({ ...stored.budget, ...patch.budget }),
  }

  if (patch.apiKey !== undefined) {
    if (patch.apiKey === '') next.apiKey = undefined
    else if (safeStorage.isEncryptionAvailable()) {
      next.apiKey = safeStorage.encryptString(patch.apiKey).toString('base64')
    }
  }

  await mkdir(configDir(scope), { recursive: true })
  await writeFile(configPath(scope), `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
  return readLlmConfig(scope)
}

export interface GradingRequest {
  prompt: string
  reference: string
  answer: string
  /** Scoring points; when given the model judges each one and the caller computes the score. */
  rubric?: { id: string; text: string }[]
}

export interface GradingResult {
  /** 0–5, or null when the model could not be reached. */
  score: number | null
  feedback: string
  revisedReference: string | null
  grader: 'ai' | 'local'
  /** One verdict per rubric item (only when a rubric was sent). */
  items?: { id: string; verdict: string; quote?: string }[]
  error?: string
}

const RUBRIC_PROMPT = [
  'You mark a learner answer item by item against scoring points, like an examiner.',
  'Reply with JSON only, no prose, no code fences:',
  '{"items": [{"id": "<scoring point id>", "verdict": "yes" | "partial" | "no", "quote": "the learner\'s words it rests on, or empty"}],',
  '"feedback": "one short sentence on what to fix", "revisedReference": string|null}',
  'One entry per scoring point, in order. Judge meaning, not wording: a correct paraphrase or another',
  'language is "yes". "partial" = the idea is there but incomplete or imprecise. "no" = missing or wrong.',
  'Quote only words that are in the answer. Do not give an overall score.',
  'revisedReference: only when the reference is missing something the answer revealed, otherwise null.',
].join(' ')

const SYSTEM_PROMPT = [
  'You grade a learner answer against a reference answer for a spaced-repetition app.',
  'Reply with JSON only, no prose, no code fences:',
  '{"score": 0-5 integer, "feedback": "one short sentence", "revisedReference": string|null}',
  'Rubric: 5 = complete and precise, 3 = right idea with gaps, 1 = vague, 0 = wrong.',
  'revisedReference: only when the reference is missing something the answer revealed,',
  'otherwise null. Keep it in the same language and style as the reference.',
].join(' ')

function userPrompt(request: GradingRequest): string {
  return [
    `Question: ${request.prompt}`,
    `Reference answer: ${request.reference}`,
    ...(request.rubric?.length
      ? ['Scoring points:', ...request.rubric.map((item) => `- [${item.id}] ${item.text}`)]
      : []),
    `Learner answer: ${request.answer || '(left blank)'}`,
  ].join('\n')
}

async function callProvider(
  provider: LlmProvider,
  model: string,
  apiKey: string,
  system: string,
  user: string,
): Promise<string> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20000)
  try {
    if (provider === 'anthropic') {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: 800,
          system,
          messages: [{ role: 'user', content: user }],
        }),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = (await response.json()) as { content?: { text?: string }[] }
      return data.content?.[0]?.text ?? ''
    }

    if (provider === 'google') {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          signal: controller.signal,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: user }] }],
          }),
        },
      )
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = (await response.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[]
      }
      return data.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
    }

    const base = provider === 'openai' ? 'https://api.openai.com/v1' : 'https://api.deepseek.com'
    const response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 800,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const data = (await response.json()) as { choices?: { message?: { content?: string } }[] }
    return data.choices?.[0]?.message?.content ?? ''
  } finally {
    clearTimeout(timer)
  }
}

/** Extract the first JSON object from a model reply (it sometimes adds prose). */
function parseReply(text: string): {
  score?: number
  feedback?: string
  revisedReference?: string | null
  items?: unknown
} {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end === -1) return {}
  try {
    return JSON.parse(text.slice(start, end + 1)) as {
      score?: number
      feedback?: string
      revisedReference?: string | null
      items?: unknown
    }
  } catch {
    return {}
  }
}

/**
 * Grade one answer. Any failure (no key, network, bad JSON) returns a null
 * score so the caller can fall back to the local grader instead of blocking
 * the session.
 */
export async function gradeWithModel(request: GradingRequest): Promise<GradingResult> {
  // Grading belongs to the Learn plugin and uses its own model settings.
  const stored = await readStored('learn')
  const provider = stored.provider ?? 'deepseek'
  const model = stored.model ?? DEFAULT_MODEL[provider]
  const apiKey = decrypt(stored.apiKey)

  if (!apiKey) {
    return { score: null, feedback: '', revisedReference: null, grader: 'local', error: 'no key' }
  }

  try {
    const byRubric = (request.rubric?.length ?? 0) > 0
    const reply = await callProvider(
      provider,
      model,
      apiKey,
      byRubric ? RUBRIC_PROMPT : SYSTEM_PROMPT,
      userPrompt(request),
    )
    const parsed = parseReply(reply)
    const items = Array.isArray(parsed.items)
      ? parsed.items.flatMap((entry) => {
          const item = entry as { id?: unknown; verdict?: unknown; quote?: unknown }
          return typeof item?.id === 'string'
            ? [
                {
                  id: item.id,
                  verdict: typeof item.verdict === 'string' ? item.verdict : 'no',
                  ...(typeof item.quote === 'string' && item.quote ? { quote: item.quote } : {}),
                },
              ]
            : []
        })
      : []
    // With a rubric the caller computes the score from the items; 0 here only marks success.
    const score = byRubric
      ? items.length > 0
        ? 0
        : null
      : typeof parsed.score === 'number'
        ? Math.max(0, Math.min(5, Math.round(parsed.score)))
        : null
    if (score === null) throw new Error('unparseable reply')
    return {
      score,
      ...(byRubric ? { items } : {}),
      feedback: typeof parsed.feedback === 'string' ? parsed.feedback : '',
      revisedReference:
        typeof parsed.revisedReference === 'string' && parsed.revisedReference.trim().length > 0
          ? parsed.revisedReference.trim()
          : null,
      grader: 'ai',
    }
  } catch (error) {
    return {
      score: null,
      feedback: '',
      revisedReference: null,
      grader: 'local',
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

/** Turns a JSON string of tool arguments into an object; bad JSON becomes `{}`. */
function parseArgs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>
  if (typeof raw !== 'string' || !raw.trim()) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** OpenAI-compatible wire format (OpenAI, DeepSeek). */
function toOpenAiMessages(system: string, messages: ChatMessage[]): unknown[] {
  const out: unknown[] = [{ role: 'system', content: system }]
  for (const message of messages) {
    if (message.role === 'user') out.push({ role: 'user', content: message.content })
    else if (message.role === 'assistant') {
      out.push({
        role: 'assistant',
        content: message.content || null,
        ...(message.toolCalls?.length
          ? {
              tool_calls: message.toolCalls.map((call) => ({
                id: call.id,
                type: 'function',
                function: { name: call.name, arguments: JSON.stringify(call.input) },
              })),
            }
          : {}),
      })
    } else {
      out.push({ role: 'tool', tool_call_id: message.toolCallId, content: message.content })
    }
  }
  return out
}

/**
 * Anthropic wire format: tool results travel as `tool_result` blocks in a user
 * turn, and consecutive results must share one user turn.
 */
function toAnthropicMessages(messages: ChatMessage[]): unknown[] {
  const out: { role: 'user' | 'assistant'; content: unknown[] }[] = []
  const push = (role: 'user' | 'assistant', block: unknown) => {
    const last = out.at(-1)
    if (last && last.role === role) last.content.push(block)
    else out.push({ role, content: [block] })
  }
  for (const message of messages) {
    if (message.role === 'user') push('user', { type: 'text', text: message.content })
    else if (message.role === 'assistant') {
      if (message.content) push('assistant', { type: 'text', text: message.content })
      for (const call of message.toolCalls ?? []) {
        push('assistant', { type: 'tool_use', id: call.id, name: call.name, input: call.input })
      }
    } else {
      push('user', { type: 'tool_result', tool_use_id: message.toolCallId, content: message.content })
    }
  }
  return out
}

async function chatProvider(
  provider: LlmProvider,
  model: string,
  apiKey: string,
  request: ChatRequest,
): Promise<ChatReply> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60000)
  const maxTokens = request.maxTokens ?? 1200
  try {
    if (provider === 'anthropic') {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          system: request.system,
          messages: toAnthropicMessages(request.messages),
          ...(request.tools.length
            ? {
                tools: request.tools.map((tool) => ({
                  name: tool.name,
                  description: tool.description,
                  input_schema: tool.parameters,
                })),
              }
            : {}),
        }),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`)
      const data = (await response.json()) as {
        content?: { type: string; text?: string; id?: string; name?: string; input?: unknown }[]
        usage?: { input_tokens?: number; output_tokens?: number }
      }
      const blocks = data.content ?? []
      const toolCalls: ToolCall[] = blocks
        .filter((block) => block.type === 'tool_use')
        .map((block) => ({ id: block.id ?? '', name: block.name ?? '', input: parseArgs(block.input) }))
      return {
        ok: true,
        message: {
          role: 'assistant',
          content: blocks
            .filter((block) => block.type === 'text')
            .map((block) => block.text ?? '')
            .join(''),
          toolCalls,
        },
        usage: {
          inputTokens: data.usage?.input_tokens ?? 0,
          outputTokens: data.usage?.output_tokens ?? 0,
        },
      }
    }

    if (provider === 'google') {
      throw new Error('Tool calling is not supported for Google yet; choose DeepSeek, OpenAI or Anthropic.')
    }

    const base = provider === 'openai' ? 'https://api.openai.com/v1' : 'https://api.deepseek.com'
    const response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        messages: toOpenAiMessages(request.system, request.messages),
        ...(request.tools.length
          ? {
              tools: request.tools.map((tool) => ({
                type: 'function',
                function: { name: tool.name, description: tool.description, parameters: tool.parameters },
              })),
            }
          : {}),
      }),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`)
    const data = (await response.json()) as {
      choices?: {
        message?: {
          content?: string | null
          tool_calls?: { id: string; function?: { name?: string; arguments?: string } }[]
        }
      }[]
      usage?: { prompt_tokens?: number; completion_tokens?: number }
    }
    const message = data.choices?.[0]?.message
    return {
      ok: true,
      message: {
        role: 'assistant',
        content: message?.content ?? '',
        toolCalls: (message?.tool_calls ?? []).map((call) => ({
          id: call.id,
          name: call.function?.name ?? '',
          input: parseArgs(call.function?.arguments),
        })),
      },
      usage: {
        inputTokens: data.usage?.prompt_tokens ?? 0,
        outputTokens: data.usage?.completion_tokens ?? 0,
      },
    }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * One step of an agent conversation: the whole history in, one assistant turn
 * out. Failures come back as `ok: false` with a reason instead of throwing, so
 * the loop can show it and stop.
 */
export async function chatWithModel(request: ChatRequest, scope: LlmScope = 'agent'): Promise<ChatReply> {
  const empty: ChatReply['message'] = { role: 'assistant', content: '', toolCalls: [] }
  const stored = await readStored(scope)
  const provider = stored.provider ?? 'deepseek'
  const model = stored.model ?? DEFAULT_MODEL[provider]
  const apiKey = decrypt(stored.apiKey)
  if (!apiKey) return { ok: false, message: empty, error: 'no key' }
  try {
    return await chatProvider(provider, model, apiKey, request)
  } catch (error) {
    return { ok: false, message: empty, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Kept for the config dialog: where the file lives. */
export function llmConfigPath(scope: LlmScope): string {
  return configPath(scope)
}

void app
