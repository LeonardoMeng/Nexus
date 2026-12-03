import { app, safeStorage } from 'electron'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Language-model settings and grading.
 *
 * The key lives in `~/.nexus/.learn/config.json`, encrypted with the OS
 * keychain (`safeStorage`) — never in the workspace, where a commit would
 * publish it.
 */
export type LlmProvider = 'deepseek' | 'openai' | 'anthropic' | 'google'

export interface LlmConfig {
  provider: LlmProvider
  model: string
  /** Whether a key is stored; the key itself never leaves the main process. */
  hasKey: boolean
}

interface StoredConfig {
  provider?: LlmProvider
  model?: string
  apiKey?: string
}

const DEFAULT_MODEL: Record<LlmProvider, string> = {
  deepseek: 'deepseek-chat',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  google: 'gemini-2.0-flash',
}

function configPath(): string {
  return join(homedir(), '.nexus', '.learn', 'config.json')
}

async function readStored(): Promise<StoredConfig> {
  try {
    return JSON.parse(await readFile(configPath(), 'utf8')) as StoredConfig
  } catch {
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

export async function readLlmConfig(): Promise<LlmConfig> {
  const stored = await readStored()
  const provider = stored.provider ?? 'deepseek'
  return {
    provider,
    model: stored.model ?? DEFAULT_MODEL[provider],
    hasKey: decrypt(stored.apiKey) !== null,
  }
}

export async function writeLlmConfig(patch: {
  provider?: LlmProvider
  model?: string
  apiKey?: string
}): Promise<LlmConfig> {
  const stored = await readStored()
  const provider = patch.provider ?? stored.provider ?? 'deepseek'
  const next: StoredConfig = {
    provider,
    model: patch.model ?? stored.model ?? DEFAULT_MODEL[provider],
    apiKey: stored.apiKey,
  }

  if (patch.apiKey !== undefined) {
    if (patch.apiKey === '') next.apiKey = undefined
    else if (safeStorage.isEncryptionAvailable()) {
      next.apiKey = safeStorage.encryptString(patch.apiKey).toString('base64')
    }
  }

  await mkdir(join(homedir(), '.nexus', '.learn'), { recursive: true })
  await writeFile(configPath(), `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
  return readLlmConfig()
}

export interface GradingRequest {
  prompt: string
  reference: string
  answer: string
}

export interface GradingResult {
  /** 0–5, or null when the model could not be reached. */
  score: number | null
  feedback: string
  revisedReference: string | null
  grader: 'ai' | 'local'
  error?: string
}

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
          max_tokens: 400,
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
        max_tokens: 400,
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
function parseReply(text: string): { score?: number; feedback?: string; revisedReference?: string | null } {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end === -1) return {}
  try {
    return JSON.parse(text.slice(start, end + 1)) as {
      score?: number
      feedback?: string
      revisedReference?: string | null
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
  const stored = await readStored()
  const provider = stored.provider ?? 'deepseek'
  const model = stored.model ?? DEFAULT_MODEL[provider]
  const apiKey = decrypt(stored.apiKey)

  if (!apiKey) {
    return { score: null, feedback: '', revisedReference: null, grader: 'local', error: 'no key' }
  }

  try {
    const reply = await callProvider(provider, model, apiKey, SYSTEM_PROMPT, userPrompt(request))
    const parsed = parseReply(reply)
    const score = typeof parsed.score === 'number' ? Math.max(0, Math.min(5, Math.round(parsed.score))) : null
    if (score === null) throw new Error('unparseable reply')
    return {
      score,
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

/** Kept for the config dialog: where the file lives. */
export function llmConfigPath(): string {
  return configPath()
}

void app
