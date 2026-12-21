import { app, BrowserWindow } from 'electron'
import { join } from 'node:path'
import { createMainWindow } from './window'
import { broadcastWorkspaceChanged, registerIpc, watchCurrentWorkspace } from './ipc'
import { startMcpServer, stopMcpServer } from './mcp'
import { buildMenu } from './menu'
import { registerAssetScheme, registerAssetProtocol } from './assets'
import { initWorkspace } from './workspace'
import { loadState, saveState } from './state'

app.setName('Nexus')

// Escape hatch for CI / container sandboxes where Chromium's own sandbox cannot
// initialise (`sandbox initialization failed: Operation not permitted`).
// Never needed on a normal desktop; the shipped app keeps the sandbox on.
if (process.env['NL_NO_SANDBOX'] === '1') {
  app.commandLine.appendSwitch('no-sandbox')
  app.commandLine.appendSwitch('disable-gpu')
}

// Allows tests / dev instances to keep their profile inside the repo instead of
// ~/Library/Application Support.
if (process.env['NL_USER_DATA']) {
  app.setPath('userData', process.env['NL_USER_DATA'])
}

let mainWindow: BrowserWindow | null = null

/** Explicit env wins, then the last opened workspace, then the default notes folder. */
async function bootstrapWorkspace(): Promise<void> {
  const explicit = process.env['NL_WORKSPACE']
  if (explicit) {
    await initWorkspace(explicit).catch((error) => console.error('[workspace]', error))
    return
  }

  const remembered = loadState().lastWorkspace
  const fallback = join(app.getPath('home'), 'WorkSpace', 'Notes')

  for (const candidate of [remembered, fallback]) {
    if (!candidate) continue
    try {
      await initWorkspace(candidate)
      if (candidate === fallback) saveState({ lastWorkspace: candidate })
      return
    } catch {
      // try the next candidate
    }
  }
}

registerAssetScheme()

const hasLock = app.requestSingleInstanceLock()

if (!hasLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.whenReady().then(async () => {
    registerIpc()
    registerAssetProtocol()
    await bootstrapWorkspace()
    mainWindow = createMainWindow()
    watchCurrentWorkspace()
    void startMcpServer(broadcastWorkspaceChanged).catch((error) => console.error('[mcp]', error))
    buildMenu({ keymap: {}, locale: 'en', onCommand: () => {}, onLocale: () => {} })
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow()
    }
  })

  app.on('will-quit', stopMcpServer)

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
