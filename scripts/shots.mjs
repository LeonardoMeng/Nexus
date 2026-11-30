/**
 * Documentation screenshots (not part of CI).
 *   node scripts/shots.mjs
 */
import path from 'node:path'
import { mkdir, cp, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'docs', 'shots')
const workDir = path.join(root, '.cache', 'shots-workspace')
const entry = path.join(root, 'apps', 'desktop', 'out', 'main', 'index.js')

await rm(workDir, { recursive: true, force: true })
await cp(path.join(root, 'fixtures', 'notes'), workDir, { recursive: true })
await mkdir(outDir, { recursive: true })

const env = {
  ...process.env,
  NODE_ENV: 'production',
  NL_USER_DATA: path.join(root, '.cache', 'userdata-shots'),
  NL_WORKSPACE: workDir,
  NL_START_PAGE: 'Artificial Intelligence/What is Artificial Intelligence (AI).md',
}
delete env.ELECTRON_RUN_AS_NODE

const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu', entry], env })
const page = await app.firstWindow()
await page.setViewportSize({ width: 1470, height: 1164 })
await page.waitForSelector('html[data-ready="1"]')
await page.waitForTimeout(400)

await page.keyboard.press('Meta+K')
await page.waitForSelector('.palette__input')
await page.locator('.palette__input').fill('machine')
await page.waitForTimeout(500)
await page.screenshot({ path: path.join(outDir, 'search-palette.png'), scale: 'css' })
await page.keyboard.press('Escape')

await page.locator('.treerow', { hasText: 'Git' }).first().click()
await page.waitForTimeout(500)
await page.screenshot({ path: path.join(outDir, 'page-switch.png'), scale: 'css' })

await page.locator('.nb-editor > *').last().click()
await page.keyboard.press('End')
await page.keyboard.press('Enter')
await page.keyboard.type('/')
await page.waitForTimeout(400)
await page.screenshot({ path: path.join(outDir, 'slash-menu.png'), scale: 'css' })

await page.keyboard.type('callout')
await page.waitForTimeout(200)
await page.keyboard.press('Enter')
await page.keyboard.type('这一条是 Callout，存成 GitHub alert 语法')
await page.waitForTimeout(600)
await page.locator('.nb-callout').hover()
await page.waitForTimeout(300)
await page.screenshot({ path: path.join(outDir, 'blocks.png'), scale: 'css' })

await page.locator('.nb-editor > *').last().click()
await page.keyboard.press('End')
await page.keyboard.type(' 第一版改动')
await page.waitForTimeout(900)
await page.keyboard.type(' 第二版改动')
await page.waitForTimeout(900)
await page.locator('.pageheader__actions [aria-label="More"]').click()
await page.locator('.pagemenu__item', { hasText: 'Version history' }).click()
await page.waitForSelector('.history__row', { timeout: 5000 })
await page.locator('.history__row').first().click()
await page.waitForTimeout(400)
await page.screenshot({ path: path.join(outDir, 'history.png'), scale: 'css' })

await page.keyboard.press('Escape').catch(() => {})
await page.locator('.history__head .iconbtn').click().catch(() => {})
await page.waitForTimeout(200)
await page.locator('.pageheader__actions [aria-label="More"]').click()
await page.locator('.pagemenu__item', { hasText: 'Appearance & layout' }).click()
await page.waitForTimeout(300)
await page.screenshot({ path: path.join(outDir, 'appearance.png'), scale: 'css' })
await page.mouse.click(700, 640)
await page.waitForTimeout(200)

// Show nesting: expand the folder page and create a subpage.
const aiRow = page.locator('.treerow', { hasText: 'Artificial Intelligence' }).first()
await aiRow.hover()
await aiRow.locator('.treerow__chevron').click()
await page.waitForTimeout(500)
await page.screenshot({ path: path.join(outDir, 'subpages.png'), scale: 'css' })

await app.close()
console.log('wrote docs/shots/{search-palette,page-switch,slash-menu,blocks,history,subpages,appearance}.png')
