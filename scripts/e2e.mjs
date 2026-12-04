/**
 * M1 end-to-end check: real filesystem CRUD through the UI.
 *
 *   node scripts/e2e.mjs
 *
 * Works on a throw-away copy of fixtures/notes so the fixture stays pristine.
 */
import path from 'node:path'
import http from 'node:http'
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const workDir = path.join(root, '.cache', 'e2e-workspace')
const entry = path.join(root, 'apps/desktop', 'out', 'main', 'index.js')
const START = 'Artificial Intelligence/What is Artificial Intelligence (AI).md'

let failures = 0
const check = (name, ok, detail = '') => {
  if (ok) {
    console.log(`  ✓ ${name}`)
  } else {
    failures += 1
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

await rm(workDir, { recursive: true, force: true })
// Fresh profile: localStorage (tabs, keymap, TOC, font size) must not leak
// between runs or the assertions become order-dependent.
await rm(path.join(root, '.cache', 'userdata-e2e-run'), { recursive: true, force: true })
// Plugin storage persists by design; tests start from an empty one.
await rm(path.join(root, '.cache', 'plugin-root'), { recursive: true, force: true })
await mkdir(workDir, { recursive: true })
await cp(path.join(root, 'fixtures', 'notes'), workDir, { recursive: true })

// The workspace is a git repository in real use; tests start with one commit.
const git = promisify(execFile)
await git('git', ['init', '-q'], { cwd: workDir })
await git('git', ['config', 'user.email', 'e2e@example.com'], { cwd: workDir })
await git('git', ['config', 'user.name', 'E2E'], { cwd: workDir })
await git('git', ['add', '-A'], { cwd: workDir })
await git('git', ['commit', '-qm', 'fixtures'], { cwd: workDir })

const env = {
  ...process.env,
  NODE_ENV: 'production',
  NL_PLUGIN_ROOT: path.join(root, '.cache', 'plugin-root'),
  NL_USER_DATA: path.join(root, '.cache', 'userdata-e2e-run'),
  NL_WORKSPACE: workDir,
  NL_START_PAGE: START,
}
delete env.ELECTRON_RUN_AS_NODE

const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu', entry], env })
const page = await app.firstWindow()

try {
  await page.waitForSelector('html[data-ready="1"]', { timeout: 20000 })
  await page.waitForSelector('.treerow', { timeout: 10000 })

  console.log('\n[1] 启动即加载工作区')
  const rows = await page.locator('.treerow').count()
  // 20 top-level pages, plus the open page and its outline rows.
  check(`侧栏渲染 ${rows} 个页面行（≥20）`, rows >= 20, `实际 ${rows}`)
  check(
    '默认打开首页',
    (await page.locator('.doc__title').textContent()) === 'What is Artificial Intelligence (AI)',
  )

  // Nesting must already be right on the first paint, not after a click.
  const bootHeading = await page
    .locator('.toc-heading')
    .first()
    .evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft))
  const bootPage = await page
    .locator('.treerow[data-relpath="Artificial Intelligence/What is Artificial Intelligence (AI).md"]')
    .evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft))
  check('首屏标题就缩进在页面下', bootHeading > bootPage, `${bootPage} → ${bootHeading}`)
  check('正文由 md 渲染', (await page.locator('.doc__body p').count()) > 3)

  console.log('\n[2] 点击页面切换')
  await page.locator('.treerow', { hasText: 'Git' }).first().click()
  await page.waitForFunction(
    () => document.querySelector('.doc__title')?.textContent === 'Git',
    undefined,
    { timeout: 5000 },
  )
  check('切换到 Git 页', true)
  check(
    '面包屑只剩当前页',
    (await page.locator('.crumbs__item').count()) === 1,
    `实际 ${await page.locator('.crumbs__item').count()}`,
  )

  console.log('\n[3] 新建页面（⌘N），文件名跟随标题')
  const before = (await readdir(workDir)).length
  await page.keyboard.press('Meta+N')
  const titleSelected = await page
    .waitForFunction(() => window.getSelection()?.toString() === 'Untitled', undefined, { timeout: 8000 })
    .then(() => true)
    .catch(() => false)
  check('磁盘上多出一个文件', (await readdir(workDir)).length === before + 1)
  check('新页面标题已全选，可直接覆盖', titleSelected)
  await page.keyboard.type('新建的页面')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(900)
  const filesAfterCreate = await readdir(workDir)
  check('文件名变成标题', filesAfterCreate.includes('新建的页面.md'), filesAfterCreate.join(','))
  check('不再留下 Untitled.md', !filesAfterCreate.includes('Untitled.md'))
  const createdBody = await readFile(path.join(workDir, '新建的页面.md'), 'utf8')
  check('frontmatter 与文件名一致', createdBody.includes('title: 新建的页面'))

  console.log('\n[4] 侧栏双击重命名（同样改文件名）')
  const newRow = page.locator('.treerow', { hasText: '新建的页面' }).first()
  await newRow.dblclick()
  await page.locator('.treerow__input').fill('E2E 重命名')
  await page.locator('.treerow__input').press('Enter')
  await page.waitForTimeout(900)
  const renamedFiles = await readdir(workDir)
  check('文件再次改名', renamedFiles.includes('E2E 重命名.md'), renamedFiles.join(','))
  check(
    '侧栏显示新标题',
    (await page.locator('.treerow', { hasText: 'E2E 重命名' }).count()) === 1,
  )

  console.log('\n[5] ⌘K 全文搜索')
  await page.keyboard.press('Meta+K')
  await page.waitForSelector('.palette__input', { timeout: 5000 })
  await page.locator('.palette__input').fill('spam')
  await page.waitForFunction(
    () => {
      const first = document.querySelector('.palette__title')?.textContent ?? ''
      return document.querySelectorAll('.palette__row').length > 0 && first.includes('Artificial Intelligence')
    },
    undefined,
    { timeout: 5000 },
  )
  const hitTitles = await page.locator('.palette__title').allTextContents()
  check('正文命中被搜出来', hitTitles.some((t) => t.includes('Artificial Intelligence')))
  await page.locator('.palette__input').press('Enter')
  const opened = await page
    .waitForFunction(
      () => document.querySelector('.doc__title')?.textContent?.includes('Artificial Intelligence'),
      undefined,
      { timeout: 5000 },
    )
    .then(() => true)
    .catch(() => false)
  check('回车打开命中页', opened)

  console.log('\n[6] 拖拽排序')
  const orderBefore = (await readdir(workDir)).filter((f) => f.endsWith('.md')).sort()
  let treeText = await page.locator('.treerow__title').allTextContents()
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (treeText.indexOf('LangChain') < treeText.indexOf('Data Science')) break
    await page
      .locator('.treerow', { hasText: 'LangChain' })
      .first()
      .dragTo(page.locator('.treerow', { hasText: 'Data Science' }).first(), {
        targetPosition: { x: 40, y: 2 },
      })
    await page.waitForTimeout(700)
    treeText = await page.locator('.treerow__title').allTextContents()
  }
  check(
    'LangChain 排到 Data Science 之前',
    treeText.indexOf('LangChain') < treeText.indexOf('Data Science'),
    treeText.slice(0, 3).join(' | '),
  )
  const orderAfter = (await readdir(workDir)).filter((f) => f.endsWith('.md')).sort()
  check('磁盘顺序未变（只改 order 字段）', orderBefore.join() === orderAfter.join())

  console.log('\n[7] 编辑器写回 markdown')
  const aiFolder = page.locator('.treerow', { hasText: 'Artificial Intelligence' }).first()
  // The folder may already be expanded (opening a child page reveals it).
  if ((await page.locator('.treerow', { hasText: 'What is Artificial Intelligence (AI)' }).count()) === 0) {
    await aiFolder.hover()
    await aiFolder.locator('.treerow__chevron').click()
    await page.waitForTimeout(300)
  }
  await page.locator('.treerow', { hasText: 'What is Artificial Intelligence (AI)' }).first().click()
  await page.waitForFunction(
    () => document.querySelector('.doc__title')?.textContent === 'What is Artificial Intelligence (AI)',
    undefined,
    { timeout: 5000 },
  )
  await page.locator('.nb-editor > *').last().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' 编辑器输入测试')
  const articlePath = path.join(workDir, START)
  let edited = ''
  for (let i = 0; i < 30; i += 1) {
    edited = await readFile(articlePath, 'utf8').catch(() => '')
    if (edited.includes('编辑器输入测试')) break
    await page.waitForTimeout(100)
  }
  check('输入内容落盘', edited.includes('编辑器输入测试'))
  check('标题 frontmatter 未丢', edited.includes('title: What is Artificial Intelligence (AI)'))
  check('二级标题保留', edited.includes('## Real-World Example: How AI Makes a Decision'))
  check('三级标题保留', edited.includes('### 1. Machine Learning (ML)'))
  check('无序列表保留', edited.includes('- Simulates human intelligence through learning and reasoning.'))
  check('有序列表 + 粗体保留', edited.includes('1. **Input**: An email arrives.'))
  check('引用块保留', edited.includes('> Email Received → Analyze Data → Identify Patterns'))
  check('链接保留', edited.includes('https://www.geeksforgeeks.org/artificial-intelligence/what-is-artificial-intelligence-ai/'))

  console.log('\n[8] 斜杠菜单与浮动工具条')
  await page.locator('.treerow', { hasText: 'Git' }).first().click()
  await page.waitForTimeout(300)
  await page.locator('.nb-editor > *').last().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/h2')
  await page.waitForTimeout(300)
  check('斜杠菜单出现', (await page.locator('.slash').count()) === 1)
  const slashTitles = await page.locator('.slash__name').allTextContents()
  check('输入 /h2 过滤出 Heading 2', slashTitles.includes('Heading 2'), slashTitles.join(','))
  await page.keyboard.press('Enter')
  await page.keyboard.type('自动生成的小节')
  await page
    .waitForFunction(() => document.querySelectorAll('.nb-editor h2').length === 1, undefined, {
      timeout: 5000,
    })
    .catch(() => {})

  check('编辑器里出现 h2', (await page.locator('.nb-editor h2').count()) === 1)
  let gitBody = ''
  for (let attempt = 0; attempt < 30; attempt += 1) {
    gitBody = await readFile(path.join(workDir, 'Git.md'), 'utf8')
    if (gitBody.includes('## 自动生成的小节')) break
    await page.waitForTimeout(100)
  }
  check('markdown 落成 ## 标题', gitBody.includes('## 自动生成的小节'), gitBody.slice(-60))

  await page.keyboard.press('Shift+Home')
  // The toolbar waits for the selection to settle before it appears.
  await page.waitForTimeout(120)
  check('选中瞬间不弹工具条', (await page.locator('.bubble').count()) === 0)
  await page.waitForTimeout(600)
  check('选中文字出现浮动工具条', (await page.locator('.bubble').count()) === 1)
  await page.locator('.bubble__btn').first().click()
  await page.waitForTimeout(900)
  check('点 B 变粗体', (await page.locator('.nb-editor h2 strong').count()) === 1)

  console.log('\n[9] 外部改动自动同步')
  // The page open right now is Git.md (from the previous section).
  const gitPath = path.join(workDir, 'Git.md')
  const diskBefore = await readFile(gitPath, 'utf8')
  await writeFile(gitPath, diskBefore.replace('占位内容', '外部改动'), 'utf8')
  const synced = await page
    .waitForFunction(
      () => document.querySelector('.nb-editor')?.textContent?.includes('外部改动'),
      undefined,
      { timeout: 6000 },
    )
    .then(() => true)
    .catch(() => false)
  check('磁盘改动被监听到并刷新正文', synced)
  check(
    '未保存的本地内容没有被静默覆盖',
    (await page.locator('.banner').count()) === 0,
  )

  console.log('\n[10] 版本历史与恢复')
  await page.locator('.treerow', { hasText: 'Git' }).first().click()
  await page.waitForFunction(
    () => document.querySelector('.doc__title')?.textContent === 'Git',
    undefined,
    { timeout: 5000 },
  )
  await page.locator('.nb-editor > *').last().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' 历史A')
  await page.waitForTimeout(900)
  await page.keyboard.type(' 历史B')
  await page.waitForTimeout(900)

  await page.locator('.pageheader__actions [aria-label="More"]').click()
  await page.locator('.pagemenu__item', { hasText: 'Version history' }).click()
  await page.waitForSelector('.history__row', { timeout: 5000 })
  const historyRows = await page.locator('.history__row').count()
  check(`历史面板有 ${historyRows} 个版本`, historyRows >= 1)

  await page.locator('.history__row').first().click()
  await page.waitForSelector('.history__code', { timeout: 5000 })
  const preview = await page.locator('.history__code').textContent()
  check('预览能读出旧版本内容', (preview ?? '').includes('Git'))

  await page.locator('.doc-empty__btn', { hasText: 'Restore this version' }).click()
  const restored = await page
    .waitForFunction(
      () => {
        const text = document.querySelector('.nb-editor')?.textContent ?? ''
        return text.includes('历史A') && !text.includes('历史B')
      },
      undefined,
      { timeout: 6000 },
    )
    .then(() => true)
    .catch(() => false)
  check('恢复后回到旧版本（B 被回滚）', restored)
  const diskAfter = await readFile(path.join(workDir, 'Git.md'), 'utf8')
  check('恢复也写回了磁盘', diskAfter.includes('历史A') && !diskAfter.includes('历史B'))

  console.log('\n[11] 崩溃草稿恢复')
  await page.evaluate(() => {
    localStorage.setItem('nl:draft:Git.md', JSON.stringify({ markdown: '断电前没保存的内容', at: Date.now() }))
  })
  await page.locator('.treerow', { hasText: 'Data Science' }).first().click()
  await page.waitForTimeout(300)
  await page.locator('.treerow', { hasText: 'Git' }).first().click()
  await page.waitForTimeout(600)
  const bannerText = await page.locator('.banner').textContent().catch(() => '')
  check('打开页面时发现草稿并提示', (bannerText ?? '').includes('draft'), bannerText ?? '<no banner>')
  await page.locator('.banner__action', { hasText: 'Restore draft' }).click()
  const draftApplied = await page
    .waitForFunction(
      () => document.querySelector('.nb-editor')?.textContent?.includes('断电前没保存的内容'),
      undefined,
      { timeout: 5000 },
    )
    .then(() => true)
    .catch(() => false)
  check('草稿内容被放回编辑器', draftApplied)
  await page.waitForTimeout(900)
  check(
    '恢复后随即落盘',
    (await readFile(path.join(workDir, 'Git.md'), 'utf8')).includes('断电前没保存的内容'),
  )

  console.log('\n[12] 块拖拽手柄')
  await page.keyboard.press('Meta+N')
  await page.waitForSelector('.treerow__input', { timeout: 3000 }).catch(() => {})
  await page.locator('.treerow__input').press('Escape').catch(() => {})
  await page.waitForTimeout(500)
  await page.locator('.nb-editor').click()
  await page.keyboard.type('区块一')
  await page.keyboard.press('Enter')
  await page.keyboard.type('区块二')
  await page.keyboard.press('Enter')
  await page.keyboard.type('区块三')
  await page.waitForTimeout(900)

  const blocks = page.locator('.nb-editor > p')
  const orderBeforeDrag = await blocks.allTextContents()
  check('新建了三个段落', orderBeforeDrag.length === 3, orderBeforeDrag.join(' | '))

  await blocks.first().hover()
  await page.waitForTimeout(300)
  check('悬停出现拖拽手柄', (await page.locator('.drag-handle').count()) === 1)

  // HTML5 drag-and-drop from a synthetic drag is occasionally dropped by
  // Chromium; retry a couple of times before calling it a failure.
  let orderAfterDrag = await blocks.allTextContents()
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (orderAfterDrag[0] !== '区块一') break
    await blocks.first().hover()
    await page.waitForTimeout(250)
    const handleBox = await page.locator('.drag-handle').first().boundingBox()
    const lastBox = await blocks.last().boundingBox()
    if (!handleBox || !lastBox) break
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2)
    await page.mouse.down()
    await page.mouse.move(handleBox.x + 8, handleBox.y + 40, { steps: 6 })
    await page.mouse.move(lastBox.x + 24, lastBox.y + lastBox.height - 2, { steps: 12 })
    await page.mouse.up()
    await page.waitForTimeout(800)
    orderAfterDrag = await blocks.allTextContents()
  }
  check(
    '拖拽改变了块顺序',
    orderAfterDrag[0] !== '区块一' && orderAfterDrag.includes('区块一'),
    orderAfterDrag.join(' | '),
  )
  // A drop can land inside a paragraph and split it, so assert on content
  // survival rather than on an exact block count.
  const joinedAfterDrag = orderAfterDrag.join(' ')
  check(
    '三个块都没丢',
    joinedAfterDrag.includes('区块一') &&
      joinedAfterDrag.includes('区块二') &&
      joinedAfterDrag.includes('区块三'),
    joinedAfterDrag,
  )

  const draggedFile = (await readdir(workDir)).filter((f) => f.startsWith('Untitled'))
  check('拖拽结果进入新页面文件', draggedFile.length >= 1)

  console.log('\n[13] Callout 区块')
  await page.locator('.nb-editor > *').last().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/callout')
  await page.waitForSelector('.slash', { timeout: 3000 })
  await page.keyboard.press('Enter')
  await page.keyboard.type('这是一条标注')
  await page.waitForTimeout(900)
  check('编辑器里出现 callout', (await page.locator('.nb-callout').count()) === 1)
  let allMarkdown = ''
  for (const file of (await readdir(workDir)).filter((name) => name.endsWith('.md'))) {
    allMarkdown += await readFile(path.join(workDir, file), 'utf8')
  }
  check('落盘为 GitHub alert 语法', allMarkdown.includes('> [!NOTE]'))
  check('标注正文写进去了', allMarkdown.includes('这是一条标注'))

  // Re-open it: the alert syntax must parse back into a callout block.
  await page.locator('.treerow', { hasText: 'Data Science' }).first().click()
  await page.waitForTimeout(300)
  await page.keyboard.press('Meta+K')
  await page.waitForSelector('.palette__input', { timeout: 3000 })
  await page.locator('.palette__input').fill('这是一条标注')
  await page.waitForFunction(
    () => document.querySelectorAll('.palette__row').length > 0,
    undefined,
    { timeout: 5000 },
  )
  await page.locator('.palette__input').press('Enter')
  await page.waitForTimeout(800)
  check('重新打开后仍是 callout（解析往返）', (await page.locator('.nb-callout').count()) === 1)

  console.log('\n[14] 侧栏目录与标题层级')
  check('目录栏默认关闭', (await page.locator('.toc-column').count()) === 0)

  await page.locator('.treerow', { hasText: 'What is Artificial Intelligence (AI)' }).first().click()
  await page.waitForTimeout(600)
  const headingRows = await page.locator('.toc-heading').count()
  check(`侧栏里列出当前页 ${headingRows} 个标题`, headingRows >= 4, String(headingRows))
  const headingLevels = await page
    .locator('.toc-heading')
    .evaluateAll((els) => els.map((el) => Number(el.getAttribute('data-level'))))
  check(
    '标题层级用 H1/H2/H3 标记',
    headingLevels.length > 0 && headingLevels.every((level) => level >= 1 && level <= 4),
    headingLevels.join(','),
  )

  const scrollBeforeHeading = await page.evaluate(
    () => document.querySelector('.docscroll')?.scrollTop ?? 0,
  )
  await page.locator('.toc-heading').last().click()
  await page.waitForTimeout(800)
  const scrollAfterHeading = await page.evaluate(
    () => document.querySelector('.docscroll')?.scrollTop ?? 0,
  )
  check('点标题跳转过去', scrollAfterHeading > scrollBeforeHeading, `${scrollBeforeHeading} → ${scrollAfterHeading}`)

  await page.locator('.pageheader__actions [aria-label="More"]').click()
  await page.waitForTimeout(250)
  await page.locator('.pagemenu__item', { hasText: 'Appearance & layout' }).click()
  await page.waitForTimeout(500)
  if ((await page.locator('.switch').count()) === 0) {
    // The flyout occasionally misses the first click under load; one retry is
    // enough and keeps the assertion honest.
    await page.locator('.pagemenu__item', { hasText: 'Appearance & layout' }).click()
    await page.waitForTimeout(500)
  }
  check('展开外观与布局面板', (await page.locator('.switch').count()) === 2, String(await page.locator('.switch').count()))
  // Outline levels are configurable per level.
  const beforeLevels = await page.locator('.toc-heading').count()
  await page.locator('.segmented__item', { hasText: 'H3' }).click()
  await page.waitForTimeout(400)
  const afterLevels = await page.locator('.toc-heading').count()
  check('关掉 H3 后树里少了几条', afterLevels < beforeLevels, `${beforeLevels} → ${afterLevels}`)
  check(
    '关掉后不再出现 H3 行',
    (await page
      .locator('.toc-heading')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-level')))).every(
      (level) => level !== '3',
    ),
  )
  await page.locator('.segmented__item', { hasText: 'H3' }).click()
  await page.waitForTimeout(400)
  check('再点回来恢复', (await page.locator('.toc-heading').count()) === beforeLevels)

  await page.locator('.pagemenu__item', { hasText: 'Table of contents' }).click()
  await page.waitForTimeout(300)
  check('开关能打开目录栏', (await page.locator('.toc-column').count()) === 1)
  check('目录栏列出条目', (await page.locator('.toc__item').count()) >= 4)
  await page.locator('.pagemenu__item', { hasText: 'Table of contents' }).click()
  await page.waitForTimeout(300)
  check('开关能关掉目录栏', (await page.locator('.toc-column').count()) === 0)

  const bodySize = () =>
    page.evaluate(() => getComputedStyle(document.querySelector('.nb-editor')).fontSize)
  await page.locator('.segmented__item', { hasText: 'Large' }).click()
  await page.waitForTimeout(300)
  check('字号预设：大', (await bodySize()) === '18px', await bodySize())
  await page.locator('.segmented__item', { hasText: 'Small' }).click()
  await page.waitForTimeout(300)
  check('字号预设：小', (await bodySize()) === '14px', await bodySize())
  await page.locator('.segmented__item', { hasText: 'Default' }).click()
  await page.waitForTimeout(300)
  check('字号预设：默认', (await bodySize()) === '16px', await bodySize())

  await page.mouse.click(700, 900)
  await page.waitForTimeout(200)

  console.log('\n[15] 子页面与层级')
  await page.locator('.treerow', { hasText: 'LangChain' }).first().click()
  await page.waitForTimeout(400)
  await page.keyboard.press('Meta+Shift+N')
  await page.waitForTimeout(1000)
  const langchainFiles = await readdir(path.join(workDir, 'LangChain')).catch(() => [])
  check(
    '普通页面被转换成文件夹页（_index.md）',
    langchainFiles.includes('_index.md'),
    langchainFiles.join(','),
  )
  check(
    '子页面的 md 落在父级目录里',
    langchainFiles.some((name) => name.endsWith('.md') && name !== '_index.md'),
    langchainFiles.join(','),
  )
  const rowsWithChild = await page.locator('.treerow__title').allTextContents()
  check(
    '侧栏里子页面排在父级之后（层级展开）',
    rowsWithChild.indexOf('Untitled') > rowsWithChild.indexOf('LangChain'),
    rowsWithChild.slice(0, 4).join(' | '),
  )
  const childPadding = await page
    .locator('.treerow', { hasText: 'Untitled' })
    .first()
    .evaluate((el) => getComputedStyle(el).paddingLeft)
  check('子页面有层级缩进', childPadding !== '8px', childPadding)

  await page.keyboard.type('子页面A')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1000)
  const renamedChild = await readdir(path.join(workDir, 'LangChain'))
  check('子页面文件跟随标题', renamedChild.includes('子页面A.md'), renamedChild.join(','))

  console.log('\n[16] 快捷键自定义')
  await page.keyboard.press('Meta+,')
  await page.waitForSelector('.settings', { timeout: 5000 })
  const labels = await page.locator('.settings__label').allTextContents()
  check(`设置面板列出 ${labels.length} 个命令`, labels.includes('Search pages'), labels.join(','))

  const searchKey = page.locator('.settings__row', { hasText: 'Search pages' }).locator('.settings__key')
  check('默认是 ⌘K', (await searchKey.textContent()) === '⌘K')
  await searchKey.click()
  await page.keyboard.press('Meta+Shift+F')
  await page.waitForTimeout(300)
  check('重新绑定生效', (await searchKey.textContent()) === '⌘⇧F')

  const menuAccel = await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()
      ?.items.flatMap((item) => item.submenu?.items ?? [])
      .find((item) => item?.label === 'Search pages')?.accelerator,
  )
  check('原生菜单里的快捷键同步了', menuAccel === 'CmdOrCtrl+Shift+F', String(menuAccel))

  await page.locator('.settings__done').click()
  await page.waitForTimeout(200)
  await page.keyboard.press('Meta+K')
  await page.waitForTimeout(300)
  check('旧快捷键失效', (await page.locator('.palette').count()) === 0)
  await page.keyboard.press('Meta+Shift+F')
  await page.waitForTimeout(400)
  check('新快捷键可用', (await page.locator('.palette').count()) === 1)
  await page.keyboard.press('Escape')

  await page.keyboard.press('Meta+,')
  await page.waitForSelector('.settings', { timeout: 5000 })
  await page.locator('.settings__link', { hasText: 'Restore defaults' }).click()
  await page.waitForTimeout(300)
  check(
    '恢复默认设置',
    (await page.locator('.settings__row', { hasText: 'Search pages' }).locator('.settings__key').textContent()) ===
      '⌘K',
  )
  await page.locator('.settings__done').click()

  console.log('\n[17] 多标签页')
  const tabTitles = () => page.locator('.tab__title').allTextContents()
  check('初始只有一个标签', (await page.locator('.tab').count()) === 1, (await tabTitles()).join(' | '))

  await page.keyboard.press('Meta+T')
  await page.waitForTimeout(900)
  check('⌘T 新开一个标签', (await page.locator('.tab').count()) === 2)
  await page.keyboard.type('第二个标签')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(900)
  check('标签标题跟着页面标题变', (await tabTitles()).includes('第二个标签'), (await tabTitles()).join(' | '))

  await page.locator('.tab').first().click()
  await page.waitForTimeout(600)
  check(
    '点标签切回上一页',
    (await page.locator('.doc__title').textContent()) !== '第二个标签',
    await page.locator('.doc__title').textContent(),
  )

  const beforeSidebarClick = await page.locator('.tab').count()
  await page.locator('.treerow', { hasText: 'Data Science' }).first().click()
  await page.waitForTimeout(600)
  check(
    '侧栏点击复用当前标签而不是新开',
    (await page.locator('.tab').count()) === beforeSidebarClick,
    `${beforeSidebarClick} → ${await page.locator('.tab').count()}`,
  )

  await page.keyboard.press('Meta+W')
  await page.waitForTimeout(700)
  check('⌘W 关闭当前标签', (await page.locator('.tab').count()) === beforeSidebarClick - 1)

  // Close everything: the editor should fall back to the empty state.
  while ((await page.locator('.tab').count()) > 0) {
    await page.locator('.tab--active .tab__close').click()
    await page.waitForTimeout(500)
  }
  check('全部关闭后显示空状态', (await page.locator('.doc-empty').count()) === 1)
  await page.locator('.treerow', { hasText: 'Git' }).first().click()
  await page.waitForTimeout(600)
  check('从侧栏重新打开会新建标签', (await page.locator('.tab').count()) === 1)

  console.log('\n[18] 粘贴图片')
  await page.locator('.treerow', { hasText: 'Git' }).first().click()
  await page.waitForTimeout(600)
  await page.locator('.nb-editor > *').last().click()
  await page.keyboard.press('End')
  await page.evaluate(async (base64) => {
    const blob = await (await fetch(`data:image/png;base64,${base64}`)).blob()
    const file = new File([blob], 'clip.png', { type: 'image/png' })
    const transfer = new DataTransfer()
    transfer.items.add(file)
    document
      .querySelector('.nb-editor')
      ?.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }),
      )
  }, 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAFElEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC')
  await page.waitForTimeout(1500)

  const imageFiles = await readdir(path.join(workDir, 'images')).catch(() => [])
  check('图片落盘到顶层 images/ 目录', imageFiles.length === 1, imageFiles.join(','))
  check('编辑器里出现图片', (await page.locator('.nb-editor img').count()) === 1)
  const imageLoaded = await page.evaluate(() => {
    const img = document.querySelector(".nb-editor img")
    return img ? { src: img.getAttribute('src'), width: img.naturalWidth } : null
  })
  check(
    '图片通过 nlfile:// 加载成功',
    (imageLoaded?.width ?? 0) > 0,
    JSON.stringify(imageLoaded),
  )
  await page.waitForTimeout(900)
  const gitWithImage = await readFile(path.join(workDir, 'Git.md'), 'utf8')
  check('markdown 用相对路径引用', /!\[[^\]]*\]\(images\/[a-f0-9]+\.png\)/.test(gitWithImage), gitWithImage.slice(-80))

  // Remote images must be pulled into images/ instead of staying a URL.
  const remotePng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAUAAAAFCAIAAAACDbGyAAAAFElEQVR4nGO0qbjDgASYGFABqXwAeyABmmliJrUAAAAASUVORK5CYII=',
    'base64',
  )
  const server = http.createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'image/png' })
    response.end(remotePng)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port

  // Re-focus the editor: after an image paste the selection is a node selection.
  await page.locator('.nb-editor > *').last().click()
  await page.keyboard.press('End')
  await page.evaluate((url) => {
    const transfer = new DataTransfer()
    transfer.setData('text/html', `<p><img src="${url}"></p>`)
    document
      .querySelector('.nb-editor')
      ?.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }),
      )
  }, `http://127.0.0.1:${port}/remote.png`)
  await page.waitForTimeout(2500)
  server.close()

  const imagesAfterRemote = await readdir(path.join(workDir, 'images')).catch(() => [])
  check('远程图片被下载到 images/', imagesAfterRemote.length === 2, imagesAfterRemote.join(','))
  await page.waitForTimeout(900)
  const mdWithRemote = await readFile(path.join(workDir, 'Git.md'), 'utf8')
  check(
    '正文里不留远程 URL',
    !mdWithRemote.includes('127.0.0.1') && (mdWithRemote.match(/\]\(images\//g) ?? []).length === 2,
    mdWithRemote.slice(-120),
  )

  console.log('\n[19] 页面块与父级标题')
  // Deterministic setup: a fresh page with one heading and one child page.
  await page.keyboard.press('Meta+N')
  await page.waitForTimeout(900)
  await page.keyboard.type('父页面')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(900)

  await page.locator('.nb-editor').click()
  await page.keyboard.type('# 小节')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/page')
  await page.waitForSelector('.slash', { timeout: 5000 })
  check('斜杠菜单里有页面块', (await page.locator('.slash__name').allTextContents()).includes('Page'))
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1400)
  check(
    '创建了子页面并插入页面链接原子',
    (await page.locator('.nb-editor [data-page-link]').count()) === 1,
  )

  const parentRow = page.locator('.treerow', { hasText: '父页面' }).first()
  const rowIndent = await parentRow.evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft))
  const headingIndent = await page
    .locator('.toc-heading')
    .first()
    .evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft))
  const firstLevel = Number(
    await page.locator('.toc-heading').first().getAttribute('data-level'),
  )
  check(
    '标题缩进按 H 层级递进（每级 7px）',
    Math.round(headingIndent - rowIndent) === 7 * firstLevel,
    `H${firstLevel}: ${rowIndent} → ${headingIndent}`,
  )
  check('父页面标题显示在树里', (await page.locator('.toc-heading').count()) >= 1)
  // A sub-page row expands from its icon, one level only.
  const subIcon = page.locator('.toc-heading', { hasText: 'Untitled' }).locator('.toc-heading__icon')
  if ((await subIcon.count()) > 0) {
    const before = await page.locator('.toc-heading').count()
    await subIcon.click()
    await page.waitForTimeout(600)
    check('点子页图标展开一层', (await page.locator('.toc-heading').count()) >= before)
  }


  const headingIndentNow = await page
    .locator('.toc-heading')
    .first()
    .evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft))
  const childIndentNow = await page
    .locator('.toc-heading', { hasText: 'Untitled' })
    .first()
    .evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft))
  // A subpage is written as a heading, so it indents at its own H level.
  const pageIndentNow = await page
    .locator('.treerow[data-relpath="父页面"]')
    .evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft))
  check(
    '子页面缩进等于它的 H 级别',
    Math.round(childIndentNow - pageIndentNow) === 7 * 2,
    `page ${pageIndentNow} → child ${childIndentNow}`,
  )

  // Renaming the subpage must rewrite the link that anchors it in the outline.
  check(
    '没有重复的页面行',
    (await page.locator('.treerow[data-relpath="父页面/Untitled.md"]').count()) === 0,
  )

  // Double-click renames the linked page; the file and every reference follow.
  await page.locator('.nb-editor [data-page-link]').first().dblclick()
  await page.waitForTimeout(300)
  check('双击页面链接出现输入框', (await page.locator('.nb-pagelink-input').count()) === 1)
  await page.locator('.nb-pagelink-input').fill('重命名后的子页')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1400)
  check(
    '重命名后链接文字更新',
    ((await page.locator('.nb-editor [data-page-link]').first().textContent()) ?? '').includes('重命名后的子页'),
  )
  check(
    '文件也改名了',
    (await readdir(path.join(workDir, '父页面')).catch(() => [])).some((name) =>
      name.includes('重命名后的子页'),
    ),
  )

  // Opening the subpage happens from the page-link atom.
  await page.locator('.nb-editor [data-page-link]').first().click()
  await page.waitForFunction(
    () => document.querySelector('.doc__title')?.textContent === '重命名后的子页',
    undefined,
    { timeout: 5000 },
  )
  check('点内部链接跳到子页面', true)
  check('父级标题没有跟着消失', (await page.locator('.toc-heading').count()) >= 1)
  // The outline row scrolls first; clicking it again opens the sub-page.
  await page.keyboard.press('Meta+Shift+O')
  await page.waitForTimeout(500)
  const childRow = page.locator('.toc__item', { hasText: '📄' }).last()
  if ((await childRow.count()) > 0) {
    await childRow.click()
    await page.waitForTimeout(500)
    check(
      '目录点第一次留在当前页',
      (await page.locator('.doc__title').first().textContent()) === '父页面',
    )
    await childRow.click()
    await page.waitForTimeout(700)
    check(
      '目录再点一次打开子页面',
      (await page.locator('.doc__title').first().textContent()) !== '父页面',
    )
    await page.locator('.treerow', { hasText: '父页面' }).first().click()
    await page.waitForTimeout(600)
    await page.keyboard.press('Meta+Shift+O')
    await page.waitForTimeout(300)
  }


  // Code blocks highlight per language; the picker writes the fence info string.
  await page.locator('.nb-editor p').last().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('```python')
  await page.keyboard.press('Enter')
  await page.keyboard.type('def add(a, b):')
  await page.waitForTimeout(900)
  check('代码块有高亮', (await page.locator('.nb-editor .hljs-keyword').count()) >= 1)
  check('语言选择器显示 python', (await page.locator('.nb-code__lang').last().inputValue()) === 'python')

  // Clipboard HTML without a block wrapper still yields a display formula.
  await page.locator('.nb-editor p').last().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.evaluate(() => {
    const dt = new DataTransfer()
    dt.setData('text/html', "<meta charset='utf-8'>$$x = y\\big[z\\big]$$")
    dt.setData('text/plain', '$$x = y\\big[z\\big]$$')
    document.querySelector('.nb-editor').dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
    )
  })
  await page.waitForTimeout(900)
  check(
    '无块包裹的剪贴板公式成为公式块',
    (await page.locator('.nb-math-block').count()) >= 1,
  )

  // Display maths typed in one go renders immediately and keeps its backslashes.
  await page.locator('.nb-editor p').last().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('$$\\frac{a}{b}$$', { delay: 8 })
  await page.waitForTimeout(700)
  check('输入 $$…$$ 立即渲染', (await page.locator('.nb-math-block .katex').count()) >= 1)
  await page.waitForTimeout(1400)
  const mathFile = await readFile(path.join(workDir, '父页面/_index.md'), 'utf8').catch(() => '')
  check('公式没有被重复转义', !mathFile.includes('\\\\frac'), mathFile.includes('\\frac') ? 'ok' : 'missing')

  console.log('\n[20] 三栏与分栏拖拽')
  check('右栏默认关闭', (await page.locator('.panelrail').count()) === 0)
  await page.keyboard.press('Meta+Shift+R')
  await page.waitForTimeout(400)
  check('⌘⇧R 打开右栏', (await page.locator('.panelrail').count()) === 1)

  const sidebarWidthBefore = await page
    .locator('.sidebar')
    .evaluate((el) => el.getBoundingClientRect().width)
  const handles = await page.locator('.splitter').evaluateAll((els) =>
    els.map((el) => {
      const rect = el.getBoundingClientRect()
      return { x: rect.x, width: rect.width }
    }),
  )
  check('出现两个拖拽把手', handles.length === 2, String(handles.length))

  await page.mouse.move(handles[0].x + handles[0].width / 2, 600)
  await page.mouse.down()
  await page.mouse.move(handles[0].x + handles[0].width / 2 + 60, 600, { steps: 5 })
  await page.mouse.up()
  await page.waitForTimeout(250)
  const sidebarWidthAfter = await page
    .locator('.sidebar')
    .evaluate((el) => el.getBoundingClientRect().width)
  check(
    '拖拽能调整左栏宽度',
    sidebarWidthAfter > sidebarWidthBefore + 30,
    `${sidebarWidthBefore} → ${sidebarWidthAfter}`,
  )

  const railWidthBefore = await page
    .locator('.panelrail')
    .evaluate((el) => el.getBoundingClientRect().width)
  const railHandle = handles[1]
  await page.mouse.move(railHandle.x + railHandle.width / 2, 600)
  await page.mouse.down()
  await page.mouse.move(railHandle.x + railHandle.width / 2 - 50, 600, { steps: 5 })
  await page.mouse.up()
  await page.waitForTimeout(250)
  const railWidthAfter = await page
    .locator('.panelrail')
    .evaluate((el) => el.getBoundingClientRect().width)
  check(
    '拖拽能调整右栏宽度',
    railWidthAfter > railWidthBefore + 20,
    `${railWidthBefore} → ${railWidthAfter}`,
  )

  check(
    '宽度写进 localStorage',
    (await page.evaluate(() => localStorage.getItem('nl:layout')))?.includes('railWidth') === true,
  )

  await page.keyboard.press('Meta+Shift+R')
  await page.waitForTimeout(300)
  check('再按一次关闭右栏', (await page.locator('.panelrail').count()) === 0)

  await page.keyboard.press('Meta+\\')
  await page.waitForTimeout(500)
  check(
    '收起侧栏是真的收起',
    (await page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)) === 0,
  )
  await page.keyboard.press('Meta+\\')
  await page.waitForTimeout(500)
  check(
    '再次展开恢复宽度',
    (await page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)) > 200,
  )

  console.log('\n[21] 中英文切换')
  await page.locator('.pageheader__actions [aria-label="More"]').click()
  await page.locator('.pagemenu__item', { hasText: 'Appearance & layout' }).click()
  await page.waitForTimeout(300)
  await page.locator('.segmented__item', { hasText: '中文' }).click()
  await page.waitForTimeout(500)

  check(
    '界面切到中文',
    ((await page.locator('.search__label').textContent()) ?? '').includes('搜索或提问'),
    await page.locator('.search__label').textContent(),
  )
  const menuZh = await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.items.map((item) => item.label).join(','),
  )
  check('原生菜单同步成中文', (menuZh ?? '').includes('文件') && (menuZh ?? '').includes('显示'), menuZh)
  check(
    'html lang 同步',
    (await page.evaluate(() => document.documentElement.lang)) === 'zh-CN',
  )

  await page.locator('.segmented__item', { hasText: 'English' }).click()
  await page.waitForTimeout(500)
  check(
    '切回英文',
    ((await page.locator('.search__label').textContent()) ?? '').includes('Search or ask'),
  )
  await page.mouse.click(700, 900)
  await page.waitForTimeout(200)

  console.log('\n[22] 删除页面')
  const delRow = page.locator('.treerow', { hasText: 'E2E 重命名' }).first()
  // Deleting lives in the row's context menu, not on a visible × button.
  const hasMore = (await page.locator('.treerow__more').count()) === 0
  await delRow.click({ button: 'right' })
  await page.waitForTimeout(300)
  check('右键菜单有删除项', (await page.locator('.treemenu .blockmenu__item--danger').count()) === 1)
  await page.locator('.treemenu .blockmenu__item--danger').click()
  await page.waitForTimeout(700)
  const left = await readdir(workDir)
  check('文件已移除', !left.includes('E2E 重命名.md'), left.join(','))
  check('侧栏不再显示', (await page.locator('.treerow', { hasText: 'E2E 重命名' }).count()) === 0)

    console.log('\n[23] 文字样式预设')
  // Own page: earlier sections mutate Git, and a stale selection made this
  // section order-dependent.
  await page.keyboard.press('Meta+N')
  await page.waitForTimeout(900)
  await page.keyboard.type('样式测试')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(900)
  await page.locator('.nb-editor').click()
  await page.keyboard.type('这是一段用于验证样式的文字')
  await page.waitForTimeout(600)
  // Triple click selects the whole paragraph, the reliable way to grab a
  // selection inside a contenteditable.
  await page.locator('.nb-editor p').first().click({ clickCount: 3 })
  await page.waitForTimeout(120)
  check('刚选中时工具条不出现', (await page.locator('.bubble').count()) === 0)
  await page.waitForTimeout(600)
  check('停顿后工具条出现', (await page.locator('.bubble').count()) === 1)
  check('工具条上有四个预设色块', (await page.locator('.bubble__chip').count()) === 4)

  await page.locator('.bubble__chip').nth(1).click()
  await page.waitForTimeout(500)
  check('点色块就能上样式', (await page.locator('.nb-editor span[style]').count()) === 1)
  await page.locator('.bubble__chip').nth(1).click()
  await page.waitForTimeout(400)

  await page.locator('.nb-editor p').first().click({ clickCount: 3 })
  await page.waitForTimeout(600)
  await page.keyboard.press('Meta+Shift+1')
  await page.waitForTimeout(500)
  check(
    '快捷键给选区上样式',
    (await page.locator('.nb-editor span[style*="color"]').count()) === 1,
  )
  check('预设里的加粗一并生效', (await page.locator('.nb-editor strong').count()) >= 1)

  await page.waitForTimeout(900)
  const styledMarkdown = await readFile(path.join(workDir, '样式测试.md'), 'utf8')
  check(
    'markdown 里存成可移植的 span',
    styledMarkdown.includes('<span style="color: #E03E3E; background-color: #FAEE69">'),
    styledMarkdown.slice(0, 80),
  )

  await page.keyboard.press('Meta+Shift+1')
  await page.waitForTimeout(500)
  check('再按一次取消样式', (await page.locator('.nb-editor span[style]').count()) === 0)

  await page.keyboard.press('Meta+,')
  await page.waitForTimeout(600)
  const settingsLabels = await page.locator('.settings__label').allTextContents()
  check(
    '样式命令出现在快捷键设置里',
    settingsLabels.some((label) => label.includes('Highlight')),
    settingsLabels.filter((label) => label.includes('(')).join(' | '),
  )
  await page.locator('.settings__done').click()
  await page.waitForTimeout(300)

  console.log('\n[24] 解析（块 id + 锚点）')
  await page.locator('.nb-editor p').first().click()
  await page.waitForTimeout(250)
  await page.keyboard.press('Meta+Shift+M')
  await page.waitForTimeout(500)
  await page.keyboard.type('这段的补充说明')
  await page.waitForTimeout(1000)

  check('插入了解析块', (await page.locator('.nb-annotation').count()) === 1)
  check(
    '锚点块拿到了 id',
    (await page.locator('.nb-editor [data-bid]').count()) >= 1,
    String(await page.locator('.nb-editor [data-bid]').count()),
  )
  const anchorId = await page.locator('.nb-annotation').first().getAttribute('data-anchor')
  check('解析块记录锚点', Boolean(anchorId), String(anchorId))

  const styledPath = path.join(workDir, '样式测试.md')
  const annotated = await readFile(styledPath, 'utf8')
  check('markdown 里有块 id 标记', /<!-- \^[a-z0-9]{6} -->/.test(annotated), annotated.slice(0, 60))
  check('markdown 里有锚点标记', /<!-- @[a-z0-9]{6} -->/.test(annotated))
  check('解析正文是标准引用块', annotated.includes('> [!NOTE] 解析'))

  // Round trip: the ids must survive leaving and re-opening the page.
  await page.locator('.treerow', { hasText: 'LangChain' }).first().click()
  await page.waitForTimeout(900)
  await page.locator('.treerow', { hasText: '样式测试' }).first().click()
  await page.waitForTimeout(900)
  check('重新打开后解析还在', (await page.locator('.nb-annotation').count()) === 1)
  const reopenedAnchors = await page
    .locator('.nb-annotation')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-anchor')))
  check(
    '重新打开后锚点没丢',
    reopenedAnchors.includes(anchorId),
    `${anchorId} ∈ [${reopenedAnchors.join(',')}]`,
  )

  check(
    '默认折叠',
    (await page.locator('.nb-annotation__body').first().evaluate((el) => el.clientHeight)) === 0,
  )
  // Right rail: the annotations panel is the first registry-driven panel.
  if ((await page.locator('.panelrail').count()) === 0) {
    await page.keyboard.press('Meta+Shift+R')
    await page.waitForTimeout(500)
  }
  check('右栏有解析面板 tab', (await page.locator('.panelrail__tab').count()) === 1)
  check(
    '面板列出当前页的解析',
    (await page.locator('.panel-card').count()) === 1,
    String(await page.locator('.panel-card').count()),
  )
  await page.locator('.panel-card').first().click()
  await page.waitForTimeout(400)
  check(
    '点面板条目会高亮对应块',
    (await page.locator('.nb-editor .is-flash').count()) === 1,
  )

  await page.locator('.treerow', { hasText: 'LangChain' }).first().click()
  await page.waitForTimeout(800)
  check(
    '切页后面板清空',
    (await page.locator('.panel-card').count()) === 0 &&
      (await page.locator('.panel-empty').count()) === 1,
  )
  await page.keyboard.press('Meta+Shift+R')
  await page.waitForTimeout(300)

  // Back to the annotated page for the expand check (the NodeView remounts
  // collapsed, which is exactly the default we want).
  await page.locator('.treerow', { hasText: '样式测试' }).first().click()
  await page.waitForTimeout(900)
  await page.locator('.nb-annotation__bar').first().click()
  await page.waitForTimeout(300)

  // Copying a block must not duplicate its id: paste it into a fresh page and
  // the copy has to carry a new id, with its annotation following it.
  await page.locator('.nb-editor').click()
  await page.keyboard.press('Meta+a')
  await page.keyboard.press('Meta+c')
  await page.waitForTimeout(200)

  await page.keyboard.press('Meta+N')
  await page.waitForTimeout(900)
  await page.keyboard.type('粘贴目标页')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(900)
  await page.locator('.nb-editor').click()
  await page.keyboard.press('Meta+v')
  await page.waitForTimeout(900)

  const pastedIds = await page
    .locator('.nb-editor [data-bid]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-bid')))
  const pastedAnchors = await page
    .locator('.nb-annotation')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-anchor')))
  check('粘贴的块拿到 id', pastedIds.length === 1, pastedIds.join(','))
  check('粘贴的解析指向自己的副本', pastedAnchors[0] === pastedIds[0], `${pastedAnchors[0]} vs ${pastedIds[0]}`)

  await page.locator('.treerow', { hasText: '样式测试' }).first().click()
  await page.waitForTimeout(900)
  await page.locator('.nb-annotation__bar').first().click()
  await page.waitForTimeout(350)

  check(
    '点摘要条展开',
    (await page.locator('.nb-annotation__body').first().evaluate((el) => el.clientHeight)) > 0,
    String(await page.locator('.nb-annotation__body').first().evaluate((el) => el.clientHeight)),
  )

  console.log('\n[25] 孤儿解析的修复')
  await writeFile(
    path.join(workDir, 'Orphan.md'),
    '---\ntitle: Orphan\n---\n\n第一段。\n\n<!-- @missing -->\n> [!NOTE] 解析\n> 锚点没了的解析\n',
    'utf8',
  )
  await page.waitForTimeout(1200)
  await page.locator('.treerow', { hasText: 'Orphan' }).first().click()
  await page.waitForTimeout(900)

  if ((await page.locator('.panelrail').count()) === 0) {
    await page.keyboard.press('Meta+Shift+R')
    await page.waitForTimeout(400)
  }
  check('孤儿解析被标出来', (await page.locator('.panel-card.is-orphan').count()) === 1, String(await page.locator('.panel-card').count()))
  check('给了两个修复动作', (await page.locator('.panel-action').count()) === 2)

  await page.locator('.panel-action').first().click()
  await page.waitForTimeout(600)
  check('重新锚定后不再是孤儿', (await page.locator('.panel-card.is-orphan').count()) === 0)
  const repairedIds = await page
    .locator('.nb-editor [data-bid]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-bid')))
  check('上面的块补上了 id', repairedIds.length === 1, repairedIds.join(','))
  await page.waitForTimeout(900)
  const orphanMarkdown = await readFile(path.join(workDir, 'Orphan.md'), 'utf8')
  check(
    '文件里锚点跟着更新',
    orphanMarkdown.includes(`<!-- @${repairedIds[0]} -->`) && orphanMarkdown.includes(`<!-- ^${repairedIds[0]} -->`),
    orphanMarkdown.slice(-90),
  )

  console.log('\n[26] 公式（行内 + 块）')
  await writeFile(
    path.join(workDir, 'Math.md'),
    '---\ntitle: Math\n---\n\n行内 $E=mc^2$ 结束。\n\n价格是 $5 和 $10，不算公式。\n\n $$\n\\int_0^1 x^2\\,dx\n$$\n',
    'utf8',
  )
  await page.waitForTimeout(1200)
  await page.locator('.treerow', { hasText: 'Math' }).first().click()
  await page.waitForTimeout(900)

  check('行内公式渲染成节点', (await page.locator('.nb-math-inline').count()) === 1)
  check('块公式渲染成节点', (await page.locator('.nb-math-block').count()) >= 1)
  check('KaTeX 真的渲染了', (await page.locator('.katex').count()) >= 2)
  const mathText = (await page.locator('.nb-editor').textContent()) ?? ''
  check('价格里的美元符号没被吃掉', mathText.includes('$5 和 $10'), mathText.slice(0, 40))

  await page.locator('.nb-editor p').first().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' 补充')
  await page.waitForTimeout(1000)
  const mathMarkdown = await readFile(path.join(workDir, 'Math.md'), 'utf8')
  check('保存后行内公式原样写回', mathMarkdown.includes('$E=mc^2$'), mathMarkdown.slice(0, 60))
  check('保存后块公式原样写回', mathMarkdown.includes('$$'))
  check('价格文案原样保留', mathMarkdown.includes('$5 和 $10'))

  // A display formula pasted from a paper arrives on a single line and never
  // goes through the markdown parser, so paste has to convert it.
  await page.locator('.treerow', { hasText: 'Git' }).first().click()
  await page.waitForTimeout(800)
  await page.locator('.nb-editor p').first().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await app.evaluate(({ clipboard }) =>
    clipboard.writeText(String.raw`$$\text{Attention}(Q, K, V) = \text{softmax} V$$`),
  )
  await page.keyboard.press('Meta+v')
  await page.waitForTimeout(900)
  check('粘贴单行 $$ 变成公式块', (await page.locator('.nb-math-block').count()) >= 1)
  check('粘贴后仍渲染成 KaTeX', (await page.locator('.nb-math-block .katex').count()) >= 1)

  // Content copied from JSON / chat arrives double escaped; KaTeX reads `\\`
  // as a line break, so the command would silently degrade into letters.
  await page.locator('.nb-editor p').first().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await app.evaluate(({ clipboard }) =>
    clipboard.writeText(String.raw`$$\\text{softmax} = 1$$`),
  )
  await page.keyboard.press('Meta+v')
  await page.waitForTimeout(800)
  const pastedLatex = await page
    .locator('.nb-math-block')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-math')))
  check(
    '粘贴时修掉多余的反斜杠',
    pastedLatex.includes('\\text{softmax} = 1'),
    pastedLatex.join(' | '),
  )

  // Opening a file that stores the single-line form must work too.
  await writeFile(
    path.join(workDir, 'Attn.md'),
    '---\ntitle: Attn\n---\n\n' +
      String.raw`$$\text{Attention}(Q, K, V) = \text{softmax} V$$` +
      '\n',
    'utf8',
  )
  await page.waitForTimeout(1200)
  await page.locator('.treerow', { hasText: 'Attn' }).first().click()
  await page.waitForTimeout(900)
  check('单行公式的文件也能打开', (await page.locator('.nb-math-block').count()) === 1, String(await page.locator('.nb-math-block').count()))

} catch (error) {
  failures += 1
  console.error('\n未捕获错误:', error.message)
  await writeFile(path.join(root, '.cache', 'e2e-error.png'), await page.screenshot()).catch(() => {})
} finally {
    console.log('\n[26b] 仓库状态')
  await page.locator('.repofooter__button').click()
  await page.waitForTimeout(500)
  const footer = await page.locator('.repofooter__label').textContent()
  check('左下角显示分支', (footer ?? '').includes('main'), footer ?? '')
  check('弹出仓库面板', (await page.locator('.repofooter__popover').count()) === 1)

  const dirty = await page.locator('.repofooter__action').first().textContent()
  if ((await page.locator('.repofooter__action', { hasText: 'Commit' }).count()) > 0) {
    await page.locator('.repofooter__action', { hasText: 'Commit' }).click()
    await page.waitForTimeout(400)
    check('提交弹窗打开', (await page.locator('.commitfiles').count()) === 1)
    await page.locator('.modal textarea').fill('e2e commit')
    await page.locator('.modal .plugin-button--primary').click()
    await page.waitForTimeout(1500)
    const log = await git('git', ['log', '--pretty=%s', '-1'], { cwd: workDir })
    check('提交写进了 git 历史', log.stdout.trim() === 'e2e commit', log.stdout.trim())
  } else {
    check('提交按钮存在', false, dirty ?? 'no commit action')
  }
  await page.locator('.repofooter__scrim').click().catch(() => {})
  await page.waitForTimeout(300)

  console.log('\n[26c] 初始化仓库')
  await rm(path.join(workDir, '.git'), { recursive: true, force: true })
  await page.locator('.repofooter__button').click()
  await page.waitForTimeout(600)
  check(
    '未初始化时显示提示',
    ((await page.locator('.repofooter__label').textContent()) ?? '').includes('Not a repository'),
    (await page.locator('.repofooter__label').textContent()) ?? '',
  )
  await page.locator('.repofooter__action', { hasText: 'Initialise' }).click()
  await page.waitForTimeout(400)
  check('初始化弹窗打开', (await page.locator('.modal h2').count()) === 1)
  await page.locator('.modal .plugin-button--primary').click()
  await page.waitForTimeout(2500)
  const initialised = await git('git', ['log', '--pretty=%s', '-1'], { cwd: workDir })
    .then((result) => result.stdout.trim())
    .catch(() => '')
  check('初始化后有了首次提交', initialised === 'Initial commit', initialised)
  check(
    '状态条回到分支',
    ((await page.locator('.repofooter__label').textContent()) ?? '').includes('main'),
  )

  console.log('\n[27] 插件外壳')
  await page.locator('.quicknav__item').last().click()
  await page.waitForTimeout(500)
  check('侧栏出现插件入口', (await page.locator('.quicknav__item').count()) === 4)
  check(
    '插件有自己的菜单',
    (await page.locator('.pluginmenu__item').allTextContents()).length === 7,
    (await page.locator('.pluginmenu__item').allTextContents()).join(','),
  )
  check('主区域渲染插件视图', (await page.locator('.plugin-page h1').count()) === 1)

  await page.locator('.pluginmenu__item', { hasText: 'Settings' }).click()
  await page.waitForTimeout(600)
  check('设置页显示主题数', (await page.locator('.plugin-facts dd').count()) === 3)

  // Topics: import a JSON outline, then switch between tree and table.
  await page.locator('.pluginmenu__item', { hasText: 'Topics' }).click()
  await page.waitForTimeout(400)
  await page.locator('.plugin-toolbar .plugin-button', { hasText: 'Import' }).click()
  await page.waitForTimeout(300)
  check('Topics 导入弹窗打开', (await page.locator('.modal').count()) === 1)
  await page.locator('.modal__foot .plugin-button--primary').isDisabled()
  await page.locator('.modal__body').fill(
    JSON.stringify({
      version: 1,
      root: 'AI',
      topics: [
        { title: 'Basics', parent: 'AI' },
        { title: 'Machine Learning', parent: 'AI' },
      ],
    }),
  )
  await page.waitForTimeout(400)
  check(
    '粘贴后立即显示预览',
    ((await page.locator('.modal__summary').textContent()) ?? '').includes('3 new topic'),
  )
  await page.locator('.modal__foot .plugin-button--primary').click()
  await page.waitForTimeout(800)
  check('树形视图列出主题', (await page.locator('.topicrow').count()) === 3)
  // Create a topic through the dialog, with a parent.
  await page.locator('.plugin-toolbar .plugin-button--primary').click()
  await page.waitForTimeout(300)
  await page.locator('.modal__form input').first().fill('Deep Learning')
  await page.locator('.modal__foot .plugin-button--primary').click()
  await page.locator('.modal').waitFor({ state: 'detached', timeout: 15000 })
  check('新建主题出现在树里', (await page.locator('.topicrow').count()) === 4)

  await page.locator('.segmented__item', { hasText: 'Table' }).click()
  await page.waitForTimeout(300)
  check('表格视图有父级列', (await page.locator('.ptable__table th').allTextContents()).includes('Parent'))
  const deleteStates = await page
    .locator('.ptable__table tbody tr .rowaction')
    .evaluateAll((els) => els.map((el) => el.disabled))
  check('有子主题时父级不可删除', deleteStates.some((disabled) => disabled), JSON.stringify(deleteStates))
  check(
    '父级列显示路径',
    (await page.locator('.ptable__table tbody tr').allTextContents()).some((row) => row.includes('AI')),
  )

  // Knowledge points: import through the modal, then check the table.
  await page.locator('.pluginmenu__item', { hasText: 'Knowledge points' }).click()
  await page.waitForTimeout(500)
  await page.locator('.ptable__bar .plugin-button', { hasText: 'Import' }).click()
  await page.waitForTimeout(300)
  check('导入弹窗打开', (await page.locator('.modal').count()) === 1)
  await page.locator('.modal__body').fill(
    JSON.stringify({
      version: 1,
      root: 'AI',
      topics: [
        { title: 'Basics', parent: 'AI' },
        { title: 'Machine Learning', parent: 'AI' },
      ],
      points: [
        {
          name: 'Self-Attention',
          aliases: ['自注意力'],
          statement: '用 QKV 计算相关性',
          topics: ['AI/Basics'],
        },
        { name: 'Softmax', statement: '把分数变成概率分布' },
      ],
    }),
  )
  await page.waitForTimeout(400)
  const summary = (await page.locator('.modal__summary').textContent()) ?? ''
  check('粘贴后立即显示知识点数量', summary.includes('2 new'), summary)
  await page.locator('.modal__foot .plugin-button--primary').click()
  await page.waitForTimeout(800)
  check('导入后表格列出两条', (await page.locator('.ptable__table tbody tr').count()) === 2)
  check(
    '表格有主题列',
    (await page.locator('.ptable__table th').allTextContents()).some((text) => text.includes('Topics')),
  )

  // Search is collapsed until asked for.
  check('搜索默认收起', (await page.locator('.ptable__search').count()) === 0)
  await page.locator('.ptable__bar .iconbtn').first().click()
  await page.waitForTimeout(200)
  await page.locator('.ptable__search').fill('soft')
  await page.waitForTimeout(300)
  check('搜索能过滤行', (await page.locator('.ptable__table tbody tr').count()) === 1)
  await page.locator('.ptable__search').fill('')
  await page.waitForTimeout(200)

  await page.locator('.ptable__filterwrap .iconbtn').click()
  await page.waitForTimeout(300)
  check('筛选面板能打开', (await page.locator('.filterpanel').count()) === 1)
  await page.locator('.filterpanel select').nth(2).selectOption('reviewed')
  await page.waitForTimeout(300)
  check('按复习情况筛选生效', (await page.locator('.ptable__table tbody tr').count()) === 0)
  // Clear the filter, otherwise the row created below is hidden by it.
  await page.locator('.filterpanel .plugin-button').click()
  await page.waitForTimeout(300)

  // Create a point through the dialog.
  await page.locator('.ptable__bar .plugin-button--primary').click()
  await page.waitForTimeout(300)
  await page.locator('.modal__form input').first().fill('Cross-Entropy')
  await page.locator('.modal__form textarea').first().fill('Measures the gap between two distributions')
  await page.locator('.modal__foot .plugin-button--primary').click()
  await page.locator('.modal').waitFor({ state: 'detached', timeout: 15000 })
  check('新建知识点出现在表格里', (await page.locator('.ptable__table tbody tr').count()) === 3)

  page.once('dialog', (dialog) => dialog.accept())
  await page.locator('.ptable__table tbody tr .rowaction').first().click()
  await page.waitForTimeout(700)
  check('删除知识点生效', (await page.locator('.ptable__table tbody tr').count()) === 2)

  // Review is a group: Practice, Question bank, Mistake book.
  check(
    'Review 变成分组',
    (await page.locator('.pluginmenu__group').allTextContents()).includes('Review'),
  )

  // Questions are no longer generated: put one in the bank first.
  await page.locator('.pluginmenu__item', { hasText: 'Question bank' }).first().click()
  await page.waitForTimeout(600)
  await page.locator('.ptable__bar .plugin-button--primary').click()
  await page.waitForTimeout(400)
  await page.locator('.modal__form input').first().fill('Explain self attention')
  await page.locator('.modal__form textarea').first().fill('用 QKV 计算相关性')
  const bindChips = page.locator('.modal .chip')
  if ((await bindChips.count()) > 0) await bindChips.nth(0).click()
  await page.locator('.modal__foot .plugin-button--primary').click()
  await page.waitForTimeout(1200)

  await page.locator('.pluginmenu__item', { hasText: 'Practice' }).click()
  await page.waitForTimeout(600)
  check('练习有开始卡片', (await page.locator('.startcard').count()) === 1)
  await page.locator('.plugin-button', { hasText: 'Start review' }).click()
  await page.waitForTimeout(400)
  check('进入答题', (await page.locator('.question__prompt').count()) === 1)
  for (let round = 0; round < 6; round += 1) {
    if ((await page.locator('.question__input').count()) === 0) break
    await page.locator('.question__input').fill('用 QKV 计算相关性')
    const submit = page.locator('.plugin-button', { hasText: 'Submit' })
    if ((await submit.count()) > 0) await submit.click()
    else await page.locator('.plugin-button', { hasText: 'Next' }).click()
    await page.waitForTimeout(350)
  }
  check('交卷后不显示单题评分', (await page.locator('.grade__score').count()) === 0)
  check('结束后显示报表', (await page.locator('.report').count()) === 1)
  check('报表有评分', (await page.locator('.report__score').count()) >= 1)
  check(
    '评分标注来源（未配置模型时是本地）',
    ((await page.locator('.graderbadge').first().textContent()) ?? '').length > 0,
  )
  await page.locator('.report__bookmark input').first().check()
  await page.locator('.plugin-button', { hasText: 'Save results' }).click()
  await page.waitForTimeout(1200)
  const learnLog = await readFile(
    path.join(root, '.cache', 'plugin-root', 'learn', 'reviews.jsonl'),
    'utf8',
  ).catch(() => '')
  check('复习记录写入日志', learnLog.trim().split('\n').length >= 1, learnLog.slice(0, 40))
  const learnQuestions = JSON.parse(
    await readFile(path.join(root, '.cache', 'plugin-root', 'learn', 'questions.json'), 'utf8'),
  )
  check(
    '题目统计已更新',
    learnQuestions.questions.some((question) => question.attempts > 0),
    JSON.stringify(learnQuestions.questions.map((q) => q.attempts)),
  )

  // A manual question can be bound to several knowledge points.
  await page.locator('.pluginmenu__item', { hasText: 'Question bank' }).first().click()
  await page.waitForTimeout(700)
  await page.locator('.ptable__bar .plugin-button--primary').click()
  await page.waitForTimeout(400)
  check('新建试题弹窗打开', (await page.locator('.modal__form').count()) === 1)
  await page.locator('.modal__form input').first().fill('Which loss punishes big errors?')
  await page.locator('.modal__form textarea').first().fill('Mean squared error')
  const pointChips = page.locator('.modal .chip')
  if ((await pointChips.count()) > 0) {
    await pointChips.nth(0).click()
  }
  await page.locator('.modal__foot .plugin-button--primary').click()
  await page.waitForTimeout(1200)
  check('试题写入题库', (await page.locator('.ptable__table tbody tr').count()) >= 1)

  // Bank and mistake book are the same table with different filters.
  await page.locator('.pluginmenu__item', { hasText: 'Question bank' }).first().click()
  await page.waitForTimeout(700)
  const bankRows = await page.locator('.ptable__table tbody tr').count()
  check('题库列出题目', bankRows >= 1, String(bankRows))
  await page.locator('.pluginmenu__item', { hasText: 'Mistake book' }).click()
  await page.waitForTimeout(600)
  const mistakeRows = await page.locator('.ptable__table tbody tr').count()
  await page.locator('.pluginmenu__item', { hasText: 'Question bank' }).click()
  await page.waitForTimeout(500)
  await page.locator('.ptable__table tbody tr input[type=checkbox]').first().check()
  await page.waitForTimeout(900)
  await page.locator('.pluginmenu__item', { hasText: 'Mistake book' }).click()
  await page.waitForTimeout(600)
  const markedRows = await page.locator('.ptable__table tbody tr').count()
  check('错题本收录标记的题', markedRows >= 1 && markedRows >= mistakeRows, `${mistakeRows} → ${markedRows}`)

  const learnPoints = JSON.parse(
    await readFile(path.join(root, '.cache', 'plugin-root', 'learn', 'points.json'), 'utf8'),
  )
  check('知识点落盘到插件目录', learnPoints.points.length === 2, String(learnPoints.points.length))
  check(
    '数据在插件自己的目录里',
    (await readdir(path.join(root, '.cache', 'plugin-root'))).includes('learn'),
  )
  // Back to the plugin (the steps above left the home view).
  await page.locator('.quicknav__item').last().click()
  await page.waitForTimeout(500)
  const learnTopics = JSON.parse(
    await readFile(path.join(root, '.cache', 'plugin-root', 'learn', 'topics.json'), 'utf8'),
  )
  check(
    '导入的主题也入库',
    learnTopics.topics.length >= 3 &&
      learnTopics.topics.some((topic) => topic.path.at(-1) === 'Basics'),
    `${learnTopics.topics.length} topics`,
  )

  // Back home: the sidebar header can create a folder.
  await page.locator('.quicknav__item').first().click()
  await page.waitForTimeout(500)
  const rowsBeforeFolder = await page.locator('.treerow').count()
  await page.locator('.sidebar__section').hover()
  await page.waitForTimeout(200)
  await page.locator('.sidebar__section-actions button[title="New folder"]').click()
  await page.waitForTimeout(900)
  check(
    '新建文件夹出现在树里',
    (await page.locator('.treerow').count()) === rowsBeforeFolder + 1,
  )
  check(
    '侧栏标题显示工作区名',
    ((await page.locator('.sidebar__section-name').textContent()) ?? '').length > 0,
  )
  check(
    '新建按钮常驻且顺序为 文件夹/页面',
    (await page.locator('.sidebar__section-actions button').evaluateAll((els) =>
      els.map((el) => el.getAttribute('title')),
    )).join(',') === 'New folder,New page',
  )
  const folderEntries = await readdir(path.join(workDir, 'New folder')).catch(() => [])  // Renaming a folder moves the directory and rewrites the links into it.
  const folderRow = page.locator('.treerow', { hasText: 'New folder' }).first()
  await folderRow.dblclick()
  await page.waitForTimeout(300)
  await page.locator('.treerow__input').fill('Renamed folder')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1600)
  const renamedDir = await readdir(path.join(workDir, 'Renamed folder')).catch(() => [])
  check('重命名文件夹会移动目录', renamedDir.includes('_index.md'), renamedDir.join(','))
  check(
    '旧目录名不再存在',
    !(await readdir(workDir)).includes('New folder'),
    (await readdir(workDir)).join(','),
  )

  check('文件夹里有 _index.md', folderEntries.includes('_index.md'), folderEntries.join(','))

  await page.locator('.quicknav__item').last().click()
  await page.waitForTimeout(500)

  // Dashboard: numbers respond to the selected topic.
  await page.locator('.pluginmenu__item', { hasText: 'Dashboard' }).click()
  await page.waitForTimeout(700)
  check('Dashboard 有四个指标', (await page.locator('.dashstat').count()) === 4)
  const before = (await page.locator('.dashstat__value').allTextContents()).join(',')
  const firstTopic = page.locator('.dashrow').first()
  if ((await firstTopic.count()) > 0) {
    await firstTopic.click()
    await page.waitForTimeout(400)
    check('选中主题后指标变化', ((await page.locator('.plugin-page__lead').textContent()) ?? '').includes('Showing'))
  }

  await page.locator('.quicknav__item').first().click()
  await page.waitForTimeout(400)
  check('切回首页恢复页面树', (await page.locator('.treerow').count()) >= 20)

await app.close()
}

console.log(`\n${failures === 0 ? '全部通过' : `${failures} 项失败`}`)
process.exit(failures === 0 ? 0 : 1)
