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
    run('git', ['status', '--porcelain'], { cwd, timeout: 8000 }).catch(() => ({ stdout: '' })),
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
    .split('\n')
    .filter(Boolean)
    .map((line) => ({ status: line.slice(0, 2).trim(), path: line.slice(3) }))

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
