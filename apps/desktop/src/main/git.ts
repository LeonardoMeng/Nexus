import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { currentRoot } from './workspace'

const run = promisify(execFile)

export interface GitFileChange {
  /** Two-letter porcelain code, e.g. "M", "??", "A". */
  status: string
  path: string
}

export interface GitStatus {
  /** False when the workspace is not inside a repository. */
  isRepo: boolean
  root: string
  branch: string
  /** Commits ahead / behind the upstream. */
  ahead: number
  behind: number
  upstream: string | null
  changes: GitFileChange[]
  /** Title of the last commit, for the popover. */
  lastCommit: string | null
}

const EMPTY: GitStatus = {
  isRepo: false,
  root: '',
  branch: '',
  ahead: 0,
  behind: 0,
  upstream: null,
  changes: [],
  lastCommit: null,
}

/**
 * Reads the repository state with the user's own git.
 *
 * Everything is read-only here: the app never commits or pushes on its own.
 * A missing git binary or a non-repository workspace is a normal state, not an
 * error — the sidebar simply offers to initialise one.
 */
export async function gitStatus(): Promise<GitStatus> {
  const cwd = currentRoot()

  try {
    await run('git', ['rev-parse', '--is-inside-work-tree'], { cwd, timeout: 5000 })
  } catch {
    return { ...EMPTY, root: cwd }
  }

  const [branchOut, statusOut, logOut] = await Promise.all([
    run('git', ['status', '--porcelain=v2', '--branch'], { cwd, timeout: 8000 }).catch(() => ({ stdout: '' })),
    // -z keeps paths unquoted: `git add` rejects the quoted form git prints
    // for names containing spaces.
    run('git', ['status', '--porcelain', '-z'], { cwd, timeout: 8000 }).catch(() => ({
      stdout: '',
    })),
    run('git', ['log', '-1', '--pretty=%s'], { cwd, timeout: 5000 }).catch(() => ({ stdout: '' })),
  ])

  let branch = ''
  let ahead = 0
  let behind = 0
  let upstream: string | null = null

  for (const line of branchOut.stdout.split('\n')) {
    if (line.startsWith('# branch.head ')) branch = line.slice('# branch.head '.length).trim()
    if (line.startsWith('# branch.upstream ')) upstream = line.slice('# branch.upstream '.length).trim()
    if (line.startsWith('# branch.ab ')) {
      const match = /\+(\d+)\s+-(\d+)/.exec(line)
      if (match) {
        ahead = Number(match[1])
        behind = Number(match[2])
      }
    }
  }

  const changes: GitFileChange[] = statusOut.stdout
    .split('\0')
    .filter(Boolean)
    .map((entry) => ({ status: entry.slice(0, 2).trim(), path: entry.slice(3) }))
    // A rename entry carries the original path as the next NUL-separated token.
    .filter((change) => change.path.length > 0)

  return {
    isRepo: true,
    root: cwd,
    branch: branch || 'HEAD',
    ahead,
    behind,
    upstream,
    changes,
    lastCommit: logOut.stdout.trim() || null,
  }
}

export interface GitResult {
  ok: boolean
  message: string
}

async function runGit(args: string[], timeout = 30000): Promise<GitResult> {
  try {
    const { stdout, stderr } = await run('git', args, { cwd: currentRoot(), timeout })
    return { ok: true, message: (stdout || stderr || '').trim() }
  } catch (error) {
    const failure = error as { stderr?: string; stdout?: string; message?: string }
    return {
      ok: false,
      message: (failure.stderr || failure.stdout || failure.message || 'git failed').trim(),
    }
  }
}

/**
 * Commit the workspace (or a subset of paths).
 *
 * The app never stages on its own outside this call: a commit is something the
 * learner asks for, with a message they wrote.
 */
export async function gitCommit(message: string, paths: string[]): Promise<GitResult> {
  if (!message.trim()) return { ok: false, message: 'A commit message is required.' }
  const add = await runGit(['add', '--', ...(paths.length > 0 ? paths : ['.'])])
  if (!add.ok) return add
  return runGit(['commit', '-m', message])
}

/** Fast-forward only: a conflicting pull stops and asks a human. */
export async function gitPull(): Promise<GitResult> {
  return runGit(['pull', '--ff-only'], 60000)
}

export async function gitPush(): Promise<GitResult> {
  return runGit(['push'], 60000)
}
