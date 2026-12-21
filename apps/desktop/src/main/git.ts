import { execFile } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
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
  /** Set when the workspace lives inside another repository. */
  nested?: string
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

  let toplevel = ''
  try {
    const { stdout } = await run('git', ['rev-parse', '--show-toplevel'], { cwd, timeout: 5000 })
    toplevel = stdout.trim()
  } catch {
    return { ...EMPTY, root: cwd }
  }

  // A workspace sitting inside someone else's repository is not "tracked":
  // committing there would sweep in unrelated changes, so it is reported as
  // not-a-repository and the popover offers to initialise one.
  // macOS resolves `/tmp` to `/private/tmp`; compare real paths or every
  // workspace under a symlinked parent would look like a foreign repository.
  const same = (left: string, right: string): boolean => {
    try {
      return realpathSync(left) === realpathSync(right)
    } catch {
      return left.replace(/\/$/, '') === right.replace(/\/$/, '')
    }
  }

  if (!same(toplevel, cwd)) {
    return { ...EMPTY, root: cwd, nested: toplevel }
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

/**
 * What would be committed for these paths: tracked changes against HEAD, and
 * the text of untracked files (which `git diff` does not show). Read-only.
 */
export async function gitDiff(paths: string[], maxChars = 60000): Promise<string> {
  const scope = paths.length > 0 ? paths : ['.']
  const tracked = await runGit(['diff', 'HEAD', '--no-color', '--', ...scope])
  const untracked = await runGit(['ls-files', '--others', '--exclude-standard', '-z', '--', ...scope])
  let out = tracked.ok ? tracked.message : ''
  if (untracked.ok) {
    for (const file of untracked.message.split('\0').filter(Boolean)) {
      const text = await readFile(join(currentRoot(), file), 'utf8').catch(() => '')
      out += `\n\n--- new file: ${file}\n${text}`
    }
  }
  return out.length > maxChars ? `${out.slice(0, maxChars)}\n… (truncated)` : out.trim()
}

/** Fast-forward only: a conflicting pull stops and asks a human. */
export async function gitPull(): Promise<GitResult> {
  return runGit(['pull', '--ff-only'], 60000)
}

export async function gitPush(): Promise<GitResult> {
  return runGit(['push'], 60000)
}

/**
 * Junk that must never be committed.
 *
 * `.DS_Store` is recreated by Finder in every folder you visit, so without this
 * a notes repo collects a binary file per directory. The trash folder holds
 * deleted pages — it belongs to the app, not to the notes history.
 */
const GITIGNORE = ['.DS_Store', '**/.DS_Store', '.notion-lite/trash/', ''].join('\n')

/** Create `.gitignore` (or append the missing lines) before the first commit. */
async function ensureGitignore(): Promise<void> {
  const path = join(currentRoot(), '.gitignore')
  const existing = await readFile(path, 'utf8').catch(() => null)

  if (existing === null) {
    await writeFile(path, GITIGNORE, 'utf8')
    return
  }

  const missing = GITIGNORE.trim()
    .split('\n')
    .filter((line) => line && !existing.split('\n').some((have) => have.trim() === line))
  if (missing.length === 0) return
  const next = `${existing.replace(/\s*$/, '')}\n${missing.join('\n')}\n`
  await writeFile(path, next, 'utf8')
}

/** Point `origin` at a remote; safe to call when one already exists. */
export async function gitSetRemote(url: string): Promise<GitResult> {
  if (!url.trim()) return { ok: false, message: 'A remote URL is required.' }
  const existing = await runGit(['remote', 'get-url', 'origin'])
  if (existing.ok) return runGit(['remote', 'set-url', 'origin', url.trim()])
  return runGit(['remote', 'add', 'origin', url.trim()])
}

/**
 * Turn the workspace into a repository.
 *
 * Deliberately explicit: init, optional origin, one initial commit, optional
 * first push. Nothing here runs on its own when a workspace is opened.
 */
export async function gitInit(
  remoteUrl: string,
  options: { initialCommit: boolean; push: boolean },
): Promise<GitResult> {
  const init = await runGit(['init'])
  if (!init.ok) return init

  await ensureGitignore()

  if (remoteUrl.trim()) {
    const remote = await gitSetRemote(remoteUrl)
    if (!remote.ok) return remote
  }

  if (options.initialCommit) {
    await runGit(['add', '-A'])
    const commit = await runGit(['commit', '-m', 'Initial commit'])
    // An empty workspace has nothing to commit; that is not a failure.
    if (!commit.ok && !/nothing to commit|no changes added/i.test(commit.message)) return commit
  }

  if (options.push) {
    const push = await runGit(['push', '-u', 'origin', 'HEAD'], 90000)
    if (!push.ok) return push
  }

  return { ok: true, message: 'Repository initialised.' }
}
