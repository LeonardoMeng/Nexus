import { mkdir, readdir, readFile, unlink, writeFile, rename } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Conversation, ConversationSummary } from '../shared/agent'

/**
 * Conversations live on this machine, one file each, in `~/.nexus/chats/`.
 * They are raw transcripts (large, private), so they never go into a
 * workspace; each records the workspace root it belongs to.
 */
function chatsDir(): string {
  return join(homedir(), '.nexus', 'chats')
}

const ID = /^[\w-]{1,64}$/

function chatPath(id: string): string {
  if (!ID.test(id)) throw new Error('invalid chat id')
  return join(chatsDir(), `${id}.json`)
}

export async function listChats(workspace: string): Promise<ConversationSummary[]> {
  const names = await readdir(chatsDir()).catch(() => [] as string[])
  const out: ConversationSummary[] = []
  for (const name of names) {
    if (!name.endsWith('.json')) continue
    try {
      const chat = JSON.parse(await readFile(join(chatsDir(), name), 'utf8')) as Conversation
      if (chat.workspace !== workspace) continue
      out.push({
        id: chat.id,
        title: chat.title,
        agentId: chat.agentId,
        pageRel: chat.pageRel,
        updatedAt: chat.updatedAt,
      })
    } catch {
      // a broken file is skipped, not fatal
    }
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function readChat(id: string): Promise<Conversation | null> {
  try {
    return JSON.parse(await readFile(chatPath(id), 'utf8')) as Conversation
  } catch {
    return null
  }
}

export async function saveChat(chat: Conversation): Promise<void> {
  await mkdir(chatsDir(), { recursive: true })
  const path = chatPath(chat.id)
  const temp = `${path}.tmp`
  await writeFile(temp, JSON.stringify(chat, null, 2), { encoding: 'utf8', mode: 0o600 })
  await rename(temp, path)
}

export async function removeChat(id: string): Promise<void> {
  await unlink(chatPath(id)).catch(() => undefined)
}
