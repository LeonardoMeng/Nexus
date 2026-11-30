/**
 * Captures the app at the reference geometry (1470x1164 CSS px) for visual diffing.
 *
 *   node scripts/capture.mjs [--out docs/visual-regression]
 */
import path from 'node:path'
import { mkdir, rm, utimes } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outArgIndex = process.argv.indexOf('--out')
const outDir = outArgIndex > -1 ? path.resolve(process.argv[outArgIndex + 1]) : path.join(root, 'docs/visual-regression')

const WIDTH = 1470
const HEIGHT = 1164
const entry = path.join(root, 'apps/desktop/out/main/index.js')

function pngSize(buffer) {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
}

await mkdir(outDir, { recursive: true })
// Fresh profile every capture: localStorage / window state must not leak in.
await rm(path.join(root, '.cache', 'userdata-e2e'), { recursive: true, force: true })

const FIXTURE_ROOT = path.join(root, 'fixtures', 'notes')
const START_PAGE = 'Artificial Intelligence/What is Artificial Intelligence (AI).md'

// The reference shows "Edited 10m ago"; pin the file mtime so the label matches.
const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000)
await utimes(path.join(FIXTURE_ROOT, START_PAGE), tenMinutesAgo, tenMinutesAgo).catch(() => {})

const launchEnv = {
  ...process.env,
  NODE_ENV: 'production',
  NL_USER_DATA: path.join(root, '.cache', 'userdata-e2e'),
  NL_WORKSPACE: FIXTURE_ROOT,
  NL_START_PAGE: START_PAGE,
  // The reference screenshot has no outline column; hide it for comparability.
  NL_TOC_CLOSED: '1',
  NL_SMALL_TEXT: '1',
  NL_LOCALE: 'en',
  NL_RAIL_CLOSED: '1',
}
// Inherited from some shells/CI images; makes Electron behave as plain Node.
delete launchEnv.ELECTRON_RUN_AS_NODE

const app = await electron.launch({
  // Chromium's own sandbox cannot initialise inside restricted/CI environments,
  // and software rendering keeps screenshots deterministic across machines.
  args: ['--no-sandbox', '--disable-gpu', entry],
  env: launchEnv,
})

try {
  const page = await app.firstWindow()
  await page.waitForSelector('html[data-ready="1"]', { timeout: 20000 })

  // Preferred: emulated viewport, independent of the physical display size.
  await page.setViewportSize({ width: WIDTH, height: HEIGHT })
  await page.waitForTimeout(250)

  let shot = await page.screenshot({ scale: 'css', animations: 'disabled' })
  let size = pngSize(shot)

  if (size.width !== WIDTH || size.height !== HEIGHT) {
    // Fallback: resize the real window.
    await app.evaluate(
      ({ BrowserWindow }, [w, h]) => {
        const win = BrowserWindow.getAllWindows()[0]
        if (win) win.setContentSize(w, h)
      },
      [WIDTH, HEIGHT],
    )
    await page.waitForTimeout(400)
    shot = await page.screenshot({ scale: 'css', animations: 'disabled' })
    size = pngSize(shot)
  }

  const target = path.join(outDir, 'actual.png')
  const { writeFile } = await import('node:fs/promises')
  await writeFile(target, shot)
  console.log(`captured ${size.width}x${size.height} → ${path.relative(root, target)}`)

  const dpr = size.width / WIDTH
  if (Math.abs(dpr - Math.round(dpr)) > 0.01) {
    console.warn(`warning: non-integer device pixel ratio ${dpr}`)
  }
} finally {
  await app.close()
}
