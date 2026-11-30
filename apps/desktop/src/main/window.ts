import { BrowserWindow, shell } from 'electron'
import { join } from 'node:path'

/** Geometry of the reference screenshot: 1470x1164 CSS px. */
export const REFERENCE_WIDTH = 1470
export const REFERENCE_HEIGHT = 1164

export function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: REFERENCE_WIDTH,
    height: REFERENCE_HEIGHT,
    useContentSize: true,
    minWidth: 744,
    minHeight: 480,
    show: false,
    // Matches the sidebar surface so there is no white flash while booting.
    backgroundColor: '#FAF8F6',
    titleBarStyle: 'hiddenInset',
    // Reference: the red button's box starts at (12.8, 10.2) CSS px.
    trafficLightPosition: { x: 13, y: 14 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      // The renderer is a single-page app; keep zoom deterministic for visual tests.
      zoomFactor: 1,
    },
  })

  win.once('ready-to-show', () => win.show())

  // macOS hides the traffic lights in fullscreen, so the titlebar must drop the
  // space it reserves for them.
  const sendFullscreen = () => win.webContents.send('app:fullscreen', win.isFullScreen())
  win.on('enter-full-screen', sendFullscreen)
  win.on('leave-full-screen', sendFullscreen)

  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void win.loadURL(devUrl)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}
