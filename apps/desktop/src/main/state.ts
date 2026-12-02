import { app } from 'electron'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

export interface AppState {
  lastWorkspace?: string
  lastPage?: string
  /** Last page per workspace root, so switching workspaces does not land on a
   * page that belongs to another workspace. */
  lastPageByRoot?: Record<string, string>
  windowBounds?: { width: number; height: number }
}

function statePath(): string {
  return join(app.getPath('userData'), 'state.json')
}

export function loadState(): AppState {
  try {
    return JSON.parse(readFileSync(statePath(), 'utf8')) as AppState
  } catch {
    return {}
  }
}

export function saveState(patch: Partial<AppState>): void {
  try {
    const next = { ...loadState(), ...patch }
    mkdirSync(dirname(statePath()), { recursive: true })
    writeFileSync(statePath(), JSON.stringify(next, null, 2), 'utf8')
  } catch {
    // Losing window state must never break the app.
  }
}
