# 实施步骤：右栏面板体系（P1）

> 给执行者（AI）的施工说明。**逐条完成，每阶段末尾跑回归命令，全绿再进入下一阶段。**
> 本文档不依赖任何对话上下文，只依赖仓库现状。

---

## 0. 仓库速览与硬性约定

### 0.1 目录

```
packages/core/src/            纯逻辑（无 IO）：pages.ts（scan/serialize/标题与结构解析）
packages/theme/src/           设计 token 与主题预设
apps/desktop/src/main/        Electron 主进程：workspace.ts（读写）、ipc.ts、menu.ts、watcher.ts
apps/desktop/src/preload/     contextBridge，暴露 window.api
apps/desktop/src/shared/      api.ts（类型）、commands.ts（命令表）、i18n/{en,zh}.ts
apps/desktop/src/renderer/src/
  ├─ store.ts                 zustand 单一状态源
  ├─ i18n.ts                  useT()
  ├─ components/              TitleBar / Sidebar / MainPane / PageTree / PageMenu / TocColumn …
  ├─ editor/                  PageEditor、extensions、markdown 序列化
  └─ styles/app.css           全部样式（手写，无 Tailwind）
scripts/e2e.mjs               Playwright 端到端（check(name, ok, detail)）
scripts/capture.mjs           截图（固定 1470×1164 CSS px）
scripts/diff.py               视觉比对
```

### 0.2 五条硬性约定（违反任何一条，本阶段视为未完成）

1. **文案必须走 i18n**：所有用户可见字符串写成 `t('key')`，并在
   `shared/i18n/en.ts`（英文，key 的源头）和 `shared/i18n/zh.ts`（`satisfies Record<MessageKey,string>`）各加一条。
   渲染进程缺一条 **编译期就会失败**。
2. **样式必须用 token**：CSS 里禁止出现十六进制颜色、`rgba()`、裸 `px` 字号。
   需要新值 → 加到 `packages/theme/src/types.ts` + `presets/notion-light.ts` + `css.ts` 的 `VAR_MAP`。
   `npm run lint:tokens` 会检查。
3. **面板不能靠 `if` 渲染**：右栏内容必须由注册表数组驱动，禁止 `{tab === 'review' && <ReviewPanel/>}` 这种分支。
4. **测试用稳定选择器**：给可测元素加 `data-*`（如树行已有 `data-relpath`），不要用文案做定位。
5. **IPC 必须走 `window.api`**：渲染进程不得直接触碰 Node/文件系统。

### 0.3 每次提交前必须全绿

```bash
npm run check        # typecheck + token lint
npm run e2e          # 端到端断言（当前基线 101 条）
npm run visual       # 构建 + 截图 + 视觉比对（可选，改外观时必跑）
```

### 0.4 环境事实

- 构建产物：`apps/desktop/out/`；`npm run build` 后可用 Playwright 直接启动。
- 视觉基线固定：`NL_SMALL_TEXT=1 NL_LOCALE=en NL_TOC_CLOSED=1`（见 `scripts/capture.mjs`）。
- 历史包袱：`bin/nexus` 启动器会自动重建；e2e 每轮重建 `.cache/userdata-e2e-run`。

---

## 阶段 1：右栏作为内核插槽（✅ 已完成）

**目标**：左栏 + 文档区之外，增加一个可折叠、可拖宽的最右栏；内容暂时只放占位文案。
**不做**：不加载任何插件代码，不做面板注册表。

### 1.1 状态与持久化

- [x] `store.ts` 增加字段：
  ```ts
  railOpen: boolean      // 默认 false
  railWidth: number      // 默认 320，范围 280–560
  railTab: string | null // 默认 null；本阶段恒为 null
  setRailOpen(open: boolean): void
  setRailWidth(width: number): void
  toggleRail(): void
  ```
- [x] 初值从 `localStorage` 读取（key `nl:rail`，JSON `{open,width,tab}`），写入时机：`setRailOpen` / `setRailWidth` 之后。
- [x] 读取失败或值越界时回落到默认值（宽度 clamp 到 280–560）。

### 1.2 命令与入口

- [x] `shared/commands.ts` 增加命令 `{ id: 'toggle-rail', labelKey: 'command.toggleRail', group: 'view', accelerator: 'CmdOrCtrl+Shift+R' }`。
- [x] `main/menu.ts` 的 View 子菜单加 `command('toggle-rail')`。
- [x] `renderer/src/App.tsx` 的 `runCommand` switch 增加 `case 'toggle-rail': toggleRail()`。
- [x] `components/PageMenu.tsx` 的「外观与布局」面板加一行开关（与「本页目录」同款 switch），标签 `t('menu.rightRail')`。
- [x] i18n：`command.toggleRail`、`menu.rightRail`（en/zh 各一条）。

### 1.3 布局

- [x] `components/RightRail.tsx` 新建：
  - `railOpen === false` → 返回 `null`（**不要**用 CSS 隐藏，避免面板保持挂载）
  - 结构：`<aside class="rail" style={{ width }}>` 内含 `.rail__header`（标题 + 关闭按钮）与 `.rail__body`
  - 左侧 4px 拖拽条 `.rail__resizer`：`pointerdown` 记录起点，`pointermove` 调 `setRailWidth` 并 clamp，`pointerup` 解除监听
- [x] `components/MainPane.tsx`：在 `.docscroll` 之后渲染 `<RightRail />`（`.main-body` 已是 `display:flex`）
- [x] `styles/app.css`：
  - `.rail { flex: 0 0 auto; display:flex; flex-direction:column; min-height:0; border-left: 1px solid var(--nb-color-border); background: var(--nb-color-bg); }`
  - `.rail__header` 高度与页面头部一致（`--nb-header-height` 若不存在则用现有 `.pageheader` 的 padding 对齐）
  - `.rail__resizer { width:4px; cursor: col-resize; }` + `:hover` 用 `var(--nb-color-hover)`
  - 面板容器 `.rail__body { flex:1 1 auto; overflow-y:auto; padding: 12px 14px; }`
  - **不得**出现裸色值/字号

### 1.4 视觉基线

- [x] `scripts/capture.mjs` 的 env 增加 `NL_RAIL_CLOSED: '1'`
- [x] `preload/index.ts` 的 flags 增加 `railClosed: process.env.NL_RAIL_CLOSED === '1'`
- [x] `shared/api.ts` 的 `AppFlags` 增加 `railClosed: boolean`
- [x] `store.ts`：`railOpen` 初值再 `&& !window.api.flags.railClosed`

### 1.5 验收（阶段结束前必须通过）

- [x] `npm run check` 绿
- [x] `npm run build` 成功
- [x] 手写 Playwright 快速验证（可临时脚本，不必入库）：`⌘⇧R` 打开右栏 → `.rail` 宽度为 320 → 拖拽后宽度变化且刷新后保持
- [x] `scripts/e2e.mjs` 新增一节 `[x] 右栏`：
  ```
  ✓ 默认不显示右栏            (.rail 数量 === 0)
  ✓ ⌘⇧R 打开右栏              (.rail 数量 === 1)
  ✓ 宽度可拖拽并记住          (设置 style 后读取 localStorage)
  ✓ ⌘⇧R 关闭右栏              (.rail 数量 === 0)
  ```
- [x] `npm run visual`：相似度不得下降超过 0.5 个百分点（基线约 92.68%）

---

> **实施备注（已完成）**：额外加入了**三栏分栏拖拽**（原计划未含）：
> `components/Splitter.tsx` + 左栏/右栏两个把手，`pointer capture` 保证拖出边界不断，
> `role="separator"` + 方向键 ±16px + 双击复位。
> 宽度存 `localStorage['nl:layout']`，clamp 区间 左 200–380 / 右 280–560。
> 截图脚本加 `NL_RAIL_CLOSED=1` 保持视觉基线可比（92.68%）。e2e 新增 `[20] 三栏与分栏拖拽`。

## 阶段 2：面板契约与注册表（✅ 已完成）

**目标**：把"右栏里放什么"变成数据；定义 `PanelDefinition` / `PanelApi`；建立 mount/unmount 生命周期。
**本阶段仍只有占位面板**（一个 "Hello" 面板即可），不做审阅/运行器。

### 2.1 类型定义 `renderer/src/panels/types.ts`

- [x] 定义：
  ```ts
  export type Capability = 'workspace:read' | 'workspace:write' | 'net:llm' | 'exec:js'

  export interface PanelAnchor {
    relPath: string
    headingText?: string
    line?: number
  }

  export interface PanelApi {
    pages: {
      list(): Promise<PageSummary[]>          // 复用 store.pages 扁平化结果
      read(relPath: string): Promise<PageDocument>
    }
    editor: {
      current(): { relPath: string | null; selectionText: string }
      reveal(anchor: PanelAnchor): Promise<void>   // 打开页面并滚动到标题
    }
    nav: { openPage(relPath: string): Promise<void> }
    ui: { notify(message: string): void }
  }

  export interface PanelDefinition {
    id: string
    titleKey: MessageKey          // i18n key，不存字面量
    icon: ReactNode
    requires: Capability[]        // 声明式；本阶段仅用于渲染提示
    Component: React.ComponentType<{ api: PanelApi }>
  }
  ```

### 2.2 注册表 `renderer/src/panels/registry.ts`

- [x] `export const PANELS: PanelDefinition[] = []`（本阶段先放一个占位面板 `panel.placeholder`）
- [x] `components/RightRail.tsx` 改为：
  - tab 栏由 `PANELS.map(...)` 生成（**禁止** if 分支）
  - `railTab` 为空或不在 `PANELS` 中时，默认选中第一个
  - 面板组件接收 `api`，由 `RightRail` 用 `useMemo` 构造一次（依赖 store 的相关切片）
- [x] `PanelApi` 的实现放 `renderer/src/panels/api.ts`：内部调用 `useApp.getState()`，**不要**在面板里直接 import store（保证以后能换成 iframe 实现）

### 2.3 生命周期

- [x] `RightRail` 在切换 tab / 关闭时**卸载**旧面板（React key 用 `panel.id`）
- [x] 面板卸载必须能清理自己的订阅：`PanelApi` 提供 `on(event, cb): () => void`，事件先支持 `'activePageChanged'` 与 `'selectionChanged'`

### 2.4 验收

- [x] tab 由数据生成：临时在 `PANELS` 里加第二个占位面板，界面上应自动出现第二个 tab（验证后删掉）
- [x] 切换 tab 时旧面板 `useEffect` 的 cleanup 被调用（面板内 `console.log` 验证，随后删除日志）
- [x] `npm run check` + `npm run e2e` 绿（阶段 1 新增的断言仍然通过）

---

> **实施备注**：`renderer/src/panels/` 下 `types.ts`（契约）、`api.ts`（宿主实现）、
> `registry.tsx`（面板列表）、`AnnotationsPanel.tsx`（第一个面板）。
> 右栏改成由 `PANELS.map` 渲染 tab，切换靠 `railTab`（持久化在 `nl:layout`）。
> 面板跳转高亮最初用 DOM class，实测会被 ProseMirror 重绘抹掉，改成了 decoration
> （`editor/FlashHighlight.ts`）——这正是"用真实功能压协议"的价值。

## 阶段 3：审阅面板（R0，无模型）

**目标**：结构体检——断链、孤儿页、空页、标题跳级、重复标题、缺 title。结果列表可点击跳转。

### 3.1 纯逻辑 `packages/core/src/audit.ts`

- [ ] 类型：
  ```ts
  export type IssueCode =
    | 'broken-link' | 'orphan-page' | 'empty-page'
    | 'heading-skip' | 'duplicate-heading' | 'missing-title'
  export interface AuditIssue {
    pageRel: string
    code: IssueCode
    severity: 'error' | 'warn' | 'info'
    detail: string            // 例如缺失的链接目标、重复的标题文本
    anchor?: { headingText?: string; line?: number }
  }
  export function auditWorkspace(input: { relPath: string; markdown: string; title: string }[]): AuditIssue[]
  ```
- [ ] 规则：
  - `missing-title`：`title.trim() === ''`
  - `empty-page`：去掉标题行与空行后无正文
  - `heading-skip`：H1 之后直接出现 H3（或从 H2 跳到 H4），`anchor.headingText` = 后一个标题
  - `duplicate-heading`：同页标题文本重复（大小写不敏感）
  - `broken-link`：`[x](target)` 的 target 既不等于任何页面 relPath，也不等于 `<当前目录>/<target>`；跳过 `http(s):`、`mailto:`、`#`
  - `orphan-page`：没有任何入链（`relPath` 不等于任何链接目标）；`_index.md` 若为顶层页不参与
- [ ] 排序：`severity`（error→warn→info），同级别按 `pageRel`

### 3.2 主进程

- [ ] `workspace.ts` 增加 `export async function runAudit(): Promise<AuditIssue[]>`：遍历 `scanWorkspace()` 得到的页面，`readPage` 后交给 `auditWorkspace`
- [ ] 限制：最多扫 500 页（超出截断并在结果里标注 `truncated: true`，接口返回 `{ issues, truncated }`）
- [ ] `ipc.ts` 增加 `ipcMain.handle('audit:run', () => runAudit())`
- [ ] `shared/api.ts` 的 `pages` 增加 `audit(): Promise<{ issues: AuditIssue[]; truncated: boolean }>`
- [ ] `preload/index.ts` 转发

### 3.3 面板 `panels/review/ReviewPanel.tsx`

- [ ] 顶部：范围切换（当前页 / 整个工作区）+ 「运行检查」按钮（范围用现有 `.segmented` 样式）
- [ ] 运行中显示 `t('panel.review.running')`；错误显示原因
- [ ] 结果按 `pageRel` 分组；每行：severity 圆点 + `detail` + 页码/标题
- [ ] 点击一行 → `api.editor.reveal({ relPath, headingText: anchor?.headingText })`
- [ ] 空态：`t('panel.review.clean')`
- [ ] 无结果时顶部显示汇总：`t('panel.review.summary', { errors, warns })`
- [ ] i18n：`panel.review.*`（title / run / scopePage / scopeAll / running / clean / summary / truncated）各两条

### 3.4 注册

- [ ] `registry.ts` 增加 `{ id: 'review', titleKey: 'panel.review.title', icon: <ShieldIcon/>, requires: ['workspace:read'], Component: ReviewPanel }`
- [ ] 默认 `railTab` 为 `'review'`

### 3.5 验收（e2e 新增一节）

- [ ] 在 fixture 里造一个断链（临时 `writeFile` 到 e2e 工作区），断言：
  ```
  ✓ 审阅面板能打开
  ✓ 检查出断链                 (结果里出现 broken-link 且 detail 含目标名)
  ✓ 点击问题跳到对应页面        (.doc__title 变为该页标题)
  ```
- [ ] 清理临时文件，确保后续小节不受影响
- [ ] `npm run check` + `npm run e2e` 全绿

---

## 阶段 4：代码运行器面板

**目标**：写 JS → 运行 → 看输出。代码编辑器与输出区都由宿主提供。

> ⚠️ 本阶段是唯一引入"执行代码"的阶段。**不得**在渲染进程执行，也不得暴露 `require` / `process` / `fetch`。

### 4.1 主进程执行器

- [ ] `main/exec.ts`：
  ```ts
  export async function runJs(code: string): Promise<{ output: string; error?: string; ms: number }>
  ```
  - 使用 `node:vm` 的 `createContext`，上下文只含 `console`（把 log/info/error 收集到数组）与 `JSON`/`Math` 等安全内建
  - `vm.runInContext(code, ctx, { timeout: 3000, displayErrors: true })`
  - 输出截断到 64KB；耗时用 `Date.now()` 差值
  - **不注入** `require`、`process`、`fetch`、`Buffer`、`setTimeout`（如需异步，留到后续版本）
- [ ] `ipc.ts` 增加 `ipcMain.handle('exec:js', (_e, code: string) => runJs(code))`
- [ ] `shared/api.ts` 增加 `exec: { js(code: string): Promise<{...}> }`
- [ ] `preload/index.ts` 转发

### 4.2 面板 `panels/runner/RunnerPanel.tsx`

- [ ] 上半：`<textarea class="runner__code" spellCheck={false}>`（等宽字体、`--nb-font-mono`，无则用 `ui-monospace` 并落 token）
- [ ] 工具栏：「运行」（`⌘↵` 触发）+ 「清空输出」
- [ ] 下半：`<pre class="runner__output">` 显示 `output` / `error` / `ms`
- [ ] 面板内容持久化到 `localStorage`（key `nl:runner:code`），刷新不丢
- [ ] 首次点击运行时，用 `window.confirm(t('panel.runner.confirm'))` 显式确认一次（`localStorage['nl:runner:confirmed']` 记住）
- [ ] i18n：`panel.runner.*`（title / run / clear / confirm / empty / error / duration）

### 4.3 注册

- [ ] `registry.ts` 增加 `{ id: 'runner', requires: ['exec:js'], Component: RunnerPanel }`

### 4.4 验收

- [ ] e2e 新增：
  ```
  ✓ 运行器输出 1+1=2          (输入 console.log(1+1) 后输出含 2)
  ✓ 死循环被超时打断          (输入 while(true){}，3 秒内返回超时错误)
  ✓ 面板内容刷新后保留        (重开后 textarea 值仍在)
  ```
- [ ] 手动确认 `require` / `process` 在面板里是 `undefined`（在面板里跑 `console.log(typeof require)`）

---

## 阶段 5：收尾

- [ ] `docs/PLUGIN-PROTOCOL.md` 增补"已实现"小节：把文档里的协议与实际代码对照（`PanelDefinition` ↔ `contributes.panels`）
- [ ] `README.md`：新增「右侧面板」一节（截图 + 快捷键），更新 e2e 断言数量
- [ ] `node scripts/shots.mjs` 生成新截图；把右栏截图加进 `docs/shots/`
- [ ] `npm run visual` 记录新基线，在 README 的视觉回归表里更新
- [ ] 全量回归：`npm run check && npm run e2e && npm run visual`，三者全绿

---

## 附录 A：常见坑

| 现象 | 原因 | 处理 |
|---|---|---|
| `npm run check` 报 token 错误 | CSS 里写了裸色值/字号 | 加到 theme token 再引用 |
| 编译报 `MessageKey` 缺键 | 只加了 en 没加 zh | 两个字典同时加 |
| e2e 里 `.rail` 找不到 | 右栏默认关闭 | 先执行 `⌘⇧R` 或用 `NL_RAIL_CLOSED` 反向断言 |
| 视觉相似度骤降 | 右栏占了文档宽度 | 截图固定 `NL_RAIL_CLOSED=1`，或接受新基线并说明 |
| 面板状态互相污染 | 面板未卸载 | 用 `key={panel.id}` 强制卸载 |
| e2e 偶发失败 | 保存有 600ms 防抖 | 断言前 `waitForTimeout(900)` 或轮询 |

## 附录 B：完成定义（DoD）

一个阶段算完成，必须同时满足：

1. 该阶段所有复选框打勾
2. `npm run check` 全绿
3. `npm run e2e` 全绿，且**新增断言覆盖该阶段的行为**（不是只跑旧断言）
4. 没有新增硬编码文案（`grep -rn "[一-龥]" apps/desktop/src/renderer/src --include=*.tsx` 只应命中注释）
5. 没有 `if (tab === ...)` 形式的面板渲染分支
