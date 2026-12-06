import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'

/**
 * Who is using this machine.
 *
 * The id lives in `~/.nexus/user.json`, never in a workspace: it says who you
 * are, so it must not travel with a repository (cloning someone else's notes
 * would otherwise make you them). Generated once, on first use.
 */
export interface UserProfile {
  id: string
  name: string
}

function userPath(): string {
  return join(homedir(), '.nexus', 'user.json')
}

function defaultName(): string {
  try {
    return userInfo().username || 'me'
  } catch {
    return 'me'
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

let cached: UserProfile | null = null

async function persist(profile: UserProfile): Promise<void> {
  await mkdir(join(homedir(), '.nexus'), { recursive: true })
  await writeFile(userPath(), `${JSON.stringify(profile, null, 2)}\n`, { mode: 0o600 })
}

export async function readUser(): Promise<UserProfile> {
  if (cached) return cached
  const override = process.env.NL_USER_ID
  if (override && UUID.test(override)) {
    cached = { id: override, name: process.env.NL_USER_NAME ?? defaultName() }
    return cached
  }

  let stored: Partial<UserProfile> = {}
  try {
    stored = JSON.parse(await readFile(userPath(), 'utf8')) as Partial<UserProfile>
  } catch {
    stored = {}
  }

  const valid = typeof stored.id === 'string' && UUID.test(stored.id)
  const profile: UserProfile = {
    id: valid ? (stored.id as string) : randomUUID(),
    name: typeof stored.name === 'string' && stored.name.trim() ? stored.name.trim() : defaultName(),
  }
  if (!valid || profile.name !== stored.name) await persist(profile)
  cached = profile
  return profile
}

export async function renameUser(name: string): Promise<UserProfile> {
  const current = await readUser()
  const next = { ...current, name: name.trim() || current.name }
  if (!process.env.NL_USER_ID) await persist(next)
  cached = next
  return next
}
