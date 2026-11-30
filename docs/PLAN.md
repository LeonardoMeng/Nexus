# Notion 复刻 · 技术方案与实施计划

> 参考截图：`docs/ref/notion-reference.webp`（2300×1822，约 1.565× DPR，对应 1470×1164 的逻辑窗口）
> 版本：v1.1（2026-11-30）
> 变更：① 壳定 Electron ② 编辑器定 TipTap 自研 schema ③ **git 同步移出本期**，先纯本地 ④ 样式改为可调主题系统，不写死

---

## 0. 一句话结论

**Electron + React 19 + TipTap 3（自研块 schema）**，业务逻辑全部放在与平台无关的纯 TS 包里，通过 `PlatformAdapter` 隔离文件系统；数据是**一个文件夹 = 一堆 `.md` + YAML frontmatter**，目录层级即页面层级。

外观不是写死的像素，而是**一套可调的设计 token**：默认预设按截图做到像素级，其余全部可改。

本期没有多端同步：文件就是唯一真相，本地读写 + 本地版本历史兜底。格式保持 git 友好，git 同步作为阶段 2 直接接上，不需要改数据格式。

---

## 1. 范围

### 本期必做（P0）

| 能力 | 说明 |
|---|---|
| 工作区 | 打开任意文件夹作为工作区；扫描成页面树；新建/重命名/删除/拖拽排序与嵌套 |
| 页面编辑 | 段落、H1–H3、有序/无序/任务列表、引用、分割线、代码块（高亮）、图片、表格、Callout、Toggle；行内：粗/斜/删/码/链接/下划线/高亮/颜色 |
| 编辑体验 | 斜杠菜单、块拖拽手柄、悬浮工具条、Markdown 快捷输入、多标签页 |
| 检索 | ⌘K 全文搜索、⌘P 快速切换 |
| 持久化 | 自动保存（防抖 + 原子写）、外部改动监听、本地版本历史、崩溃恢复 |
| **主题系统** | token 化样式；默认预设 = 复刻截图；设置面板可调颜色/字号/行高/侧栏宽/内容列宽/圆角/字体；明暗模式；主题可导入导出 |
| 打包 | `.dmg`（universal），可签名/公证（待 Apple 账号） |

### 阶段 2（本期不做，但接口留好）

Git 同步（自动提交 / 拉取推送 / 冲突处理）、多端同步。

### 明确不做

数据库/看板/日历视图、多人实时协作、评论、@提及、AI、分享链接、模板市场、移动端、插件体系、Notion 官方导入。

---

## 2. 关键决策（已确认）

| 决策点 | 选择 | 理由 | 未选项与代价 |
|---|---|---|---|
| 桌面壳 | **Electron**（最新稳定版） | Notion 桌面端本身是 Electron，字体渲染、滚动、交通灯位置天然一致；Node 侧 `fs`/`watcher` 直接可用 | Tauri 2：体积小十倍，但 Win/Linux webview 不同，像素级复刻要重做一轮排版 |
| 编辑器 | **TipTap 3 + 自研块 schema** | 完全掌控文档模型与 DOM，才做得出 Notion 的块级交互（手柄、toggle、斜杠菜单）与无损 Markdown 序列化 | BlockNote：省 1–2 周，但 DOM/类名/样式是它的，改到像素级要大量覆盖；许可证需先核实 |
| 存储 | **Markdown + YAML frontmatter** | 可读、diff 友好、任何编辑器能开、永不锁定；Notion 才有的元数据全放 frontmatter | 完整 JSON 块模型：无损但不可读、diff 噪声大 |
| 同步 | **本期无**，纯本地 + 版本历史 | 单机单用户，文件系统就是真相；git 留到阶段 2 | 现在就上 git：多一层状态机，收益为零 |
| 样式 | **设计 token + 主题预设** | 「不想写死」→ 组件只引用变量，默认预设复刻截图，其余全可调 | 直接写 CSS 字面量：改一次设计要全局搜替换 |
| 前端栈 | React 19 + Vite + TS + Tailwind v4 + zustand | 生态成熟；Tailwind v4 的 CSS 变量主题正好承载 token 体系 | — |

---

## 3. 架构

### 3.1 进程与分层

```
┌──────────────────────── Renderer (React) ────────────────────────────┐
│  shell/ (TitleBar TabStrip Breadcrumb)  sidebar/  editor/  search/    │
│         ↑ 只依赖 @app/ui 与 @app/core，不 import 任何 node 内置模块     │
└──────────────────────────────────┬───────────────────────────────────┘
                       contextBridge (window.api)
┌──────────────────────────────────┴───────────────────────────────────┐
│  Main process：窗口、菜单、快捷键、文件监听、原子写、版本历史、凭据      │
│  ├─ platform/electron-adapter.ts  (PlatformAdapter 实现)               │
│  ├─ ipc/                           (契约见 3.4)                        │
│  └─ 直接调用 packages/* 的纯函数                                       │
└───────────────────────────────────────────────────────────────────────┘
```

硬约束：**渲染进程零 Node 依赖**。既保证安全（`contextIsolation: true`、`sandbox: true`），也保证可移植（换 Tauri 只重写 adapter）。

### 3.2 仓库结构

```
MyMarkdownEditor/
├─ apps/
│  ├─ desktop/            # Electron 主进程 + preload + electron-builder
│  └─ renderer/           # React 应用（也能在浏览器里跑，方便调 UI）
├─ packages/
│  ├─ core/               # 页面模型、frontmatter、MD ↔ 块 序列化、搜索索引
│  ├─ platform/           # PlatformAdapter 接口与类型（无实现）
│  ├─ editor/             # TipTap schema、NodeView、斜杠菜单
│  ├─ theme/              # token 定义、预设、解析合并、注入
│  └─ ui/                 # 基础组件（只吃 token，不含业务）
├─ docs/
│  ├─ PLAN.md
│  └─ ref/notion-reference.webp
└─ packages/sync/         # 阶段 2 占位，本期不实现
```

### 3.3 PlatformAdapter（移植 + 后续加 git 的接口）

```ts
interface PlatformAdapter {
  fs: { readText, writeText, writeBinary, readdir, stat, rename, trash, watch };
  history: { snapshot, list, read, prune };     // 本地版本历史
  dialog: { openDirectory, saveFile, message, confirm };
  secrets: { set, get, delete };
  shell: { openExternal, showInFolder };
  app: { version, platform, userDataPath, onOpenFile };
  // 阶段 2: git: { status, commit, pull, push, log, diff }
}
```

### 3.4 IPC 契约

```
workspace:open()                                 → { root, name, pages[] }
workspace:scan(root)                             → PageNode[]
page:read(relPath)                               → { frontmatter, markdown, mtime }
page:write(relPath, { frontmatter, markdown })   → { mtime }
page:create(parentRelPath, title?, type)         → { relPath }
page:rename / page:move / page:delete(→ 废纸篓)
asset:save(dataUrl, pageRelPath)                 → { relPath }   // 内容哈希去重
history:list(relPath) / history:read(relPath, id) / history:restore(...)
search:query(text, limit)                        → Hit[]
theme:load() / theme:save(theme) / theme:reset()
watch:changed                                    → event
```

所有 IPC 入参在主进程做路径白名单校验（`path.resolve` 后必须仍在工作区根内），防目录穿越。

---

## 4. 数据模型：文件系统就是数据库

### 4.1 磁盘布局

```
my-workspace/
├─ .notion-lite.json                 # 工作区设置（名称、默认主题、排序）
├─ .notion-lite/theme.json           # 本工作区主题覆盖（可选）
├─ 首页.md
├─ Artificial Intelligence/
│  ├─ What is Artificial Intelligence (AI).md
│  └─ assets/
│     └─ 9f2c…ab1.png               # 按内容哈希命名，天然去重
└─ AWS/
   └─ AWS Cloud Practitioner.md
```

规则：

- **目录 = 有子页面的页面**；目录内若有同名 `.md` 则是该页自身正文，否则为纯文件夹页。
- 文件名 slug 化（去掉 `/ \ : * ? " < > |`，截断 80 字符）；真实标题永远在 frontmatter，可随意改而不动文件名（设置里可选同步改名）。
- 一页一文件 → diff 粒度天然正确，将来接入 git 冲突范围最小。

### 4.2 Frontmatter

```yaml
---
title: What is Artificial Intelligence (AI)   # 必填，权威标题
icon: 🧠
cover: assets/9f2c.png
created: 2026-11-30T02:00:00+11:00
updated: 2026-11-30T03:40:00+11:00
order: 1.5            # 同级排序，浮点插入
collapsed: false
type: note | folder
---
```

排序写在**子页面自己**的 frontmatter 里，父目录不需要索引文件——永远不会有"索引与页面不同步"的脏数据，将来也不会有索引文件的 merge 冲突。

### 4.3 块 ↔ Markdown 映射

| Notion 块 | Markdown | 备注 |
|---|---|---|
| 段落 | 普通段落 | 块间空行 |
| H1/H2/H3 | `#` / `##` / `###` | 页面大标题走 frontmatter，不走标题块 |
| 无序/有序列表 | `- ` / `1. `，嵌套 2 空格 | |
| 待办 | `- [ ]` / `- [x]` | GFM |
| 引用 | `> ` | |
| Callout | `> [!NOTE]` GitHub alert 语法 | GitHub/Obsidian 都认 |
| 分割线 | `---` | |
| 代码块 | ``` ```lang | |
| 图片 | `![](assets/<hash>.png)` | 粘贴/拖拽落盘 |
| 表格 | GFM 表格 | 无单元格颜色/合并 |
| Toggle | `<details><summary>…</summary>…</details>` | HTML 方言 |
| 子页面 | 子目录 + `.md`，正文放 `[](./子页面.md)` 卡片 | |
| 行内 | `**b**` `*i*` `~~s~~` `` `c` `` `[t](u)` | 通用 |
| 下划线/文字色 | `<u>…</u>` / `<span class="tc-red">…</span>` | 有损但可往返 |
| 高亮 | `==text==` | Obsidian 兼容 |
| 公式 | `$…$` / `$$…$$` | KaTeX |
| 书签/嵌入 | `<a href>` 卡片降级 | 元数据丢失 |

**有损清单**（UI 上要知情）：块级背景色、多栏、数据库视图、同步块、评论、页面权限、部分嵌入元数据。

**往返测试**：`blocks → markdown → blocks'` 断言等价，属性测试 + 20 个真实样本；新增块类型必须先补 round-trip 用例。

---

## 5. 视觉系统：token 与主题（不写死）

### 5.1 三层解析

```
内置预设 (presets/notion-light.json)      ← 默认预设 = 复刻截图
      ↓ 覆盖
工作区主题 (.notion-lite/theme.json)       ← 跟着笔记库走
      ↓ 覆盖
运行时用户覆盖 (设置面板改动)               ← 存在 userData
      ↓
生成 CSS 变量 :root { --nb-*: … }
```

组件里只有 `var(--nb-color-text)`，永远不出现 `#2C2C2C` 或 `240px`。

### 5.2 主题文件结构

```jsonc
{
  "name": "Notion Light",
  "color": {
    "bg": "#FFFFFF", "sidebarBg": "#FAF8F6",
    "text": "#2C2C2C", "textMuted": "#979895",
    "border": "#EDEBE9", "hover": "#EFEDE9",
    "accent": "#2383E2", "codeBg": "#F1F1EF",
    "selection": "rgba(35,131,226,.18)"
  },
  "layout": { "sidebarWidth": 240, "contentWidth": 580, "titleBarHeight": 31 },
  "type": {
    "fontStack": "-apple-system, \"PingFang SC\", \"Helvetica Neue\", \"Apple Color Emoji\"",
    "monoStack": "SFMono-Regular, Menlo, monospace",
    "bodySize": 16, "lineHeight": 1.5, "h1": 40, "h2": 24, "h3": 20
  },
  "shape": { "radiusSm": 6, "radiusMd": 10 },
  "density": { "blockGap": 2, "listIndent": 24 }
}
```

JSON → CSS 变量由一个纯函数生成，不手工维护两份。

### 5.3 可调项（设置 → 外观）

- 颜色：背景、文字、次要文字、边框、hover、选中、强调色
- 尺寸：侧栏宽、内容列宽、圆角、行高、正文字号、块间距
- 字体：正文/等宽字体栈
- 明暗：light / dark / 跟随系统（dark 是另一套预设，复用同一批变量名）
- 高级：自定义 CSS 注入（兜住 1% token 表达不了的东西）、主题导入导出

### 5.4 防写死的机械保障

- ESLint 规则：`apps/renderer/src/**` 内禁止十六进制颜色与魔法尺寸字面量；只允许出现在 `packages/theme/**`。
- 组件库快照测试：所有基础组件必须在"默认预设"和"高对比预设"两套 token 下都能渲染。
- 视觉回归只针对**默认预设**跑，保证"复刻"这条线不被主题改动带偏。

---

## 6. 本地安全网（替代 git 的部分职责）

没有 git 就没有后悔药，所以：

- **原子写**：`写 .tmp → fsync → rename`，断电不留半个文件。
- **版本历史**：保存时若内容变化且距上次快照 >2 分钟，复制一份到 `userData/history/<pathHash>/<ISO8601>.md`；每页保留最近 200 份 / 30 天。UI 里有"页面历史"抽屉，可预览、可回滚。
- **崩溃恢复**：编辑中的脏缓冲每 5 秒写 `userData/drafts/`，启动时比对 mtime 提示恢复。
- **废纸篓**：删除走系统回收站，不 `rm`。

---

## 7. 阶段 2：Git 同步（本期不实现，设计先留）

- 工作区根即仓库根；首次打开非 git 目录询问 `git init` + 首提交。
- 自动提交：编辑静止 10s / 切页 / 失焦 / 关闭时，无改动跳过；message `edit(<相对路径>): <标题>` + trailer `Autocommit: true`。
- 自动 fetch（5 分钟）只提示；手动同步 `commit → pull --rebase --autostash → push`。
- 冲突：中止 rebase，双方内容落成 `<name>.conflict-<host>-<ts>.md`，三栏对比视图给三个选项（留本地/留远端/都留）。
- 认证：HTTPS + PAT 存 Keychain；SSH 复用系统 agent。
- 实现选型：`simple-git`（调系统 git，SSH/凭据全复用），封装在 `packages/sync`，可替换为 isomorphic-git。

本期只需要保证**数据格式已经是 git 友好的**（一页一文件、无二进制元数据、无索引文件），这条已经满足。

---

## 8. UI 复刻规格（默认预设的实测值）

| Token | 实测值 | 依据 |
|---|---|---|
| 侧栏宽 | 240px（含 1px 右边框） | 边界 373/1.565 ≈ 238px |
| 侧栏底色 | `#FAF8F6` | 区域采样 |
| 主区底色 | `#FFFFFF` | 采样 |
| 顶栏高 | ≈31px，与侧栏同色连通 | 交通灯直径 19px ≈ 12pt，据此定标 |
| 主文字 | `#2C2C2C` | H1 区域主色 |
| 次要文字 | `#979895` | "Edited 10m ago" |
| 侧栏条目 | 高 28px / 圆角 6px / 14px / hover `#EFEDE9` | 目测 + 采样 |
| 正文 | 16px / 行高 1.5 | 行距 24px |
| H1/H2/H3 | 40 / 24 / 20px，700 / 600 / 600 | |
| 内容列 | ≈580px（1470 窗口下居中） | 左边界 544px |
| 字体栈 | 系统字体 + PingFang SC 回退 | 中文渲染正确 |

### 组件树

```
App
├─ TitleBar            交通灯占位 + 侧栏折叠 + 搜索/新建
├─ TabStrip            多标签、拖拽排序、⌘T/⌘W
├─ Sidebar
│  ├─ SearchTrigger    "Search or ask" ⌘K
│  ├─ QuickNav         Home / Inbox / Calendar
│  ├─ SectionHeader    "Private"
│  ├─ PageTree         虚拟化 + 拖拽 + 折叠 + emoji
│  └─ SidebarFooter    账户行 / 设置入口
├─ PageHeader          面包屑 + "Edited 10m ago" + ⋯ 菜单
├─ DocView
│  ├─ PageMeta         图标、标题（contentEditable）、封面
│  ├─ Editor           TipTap + BlockHandle + SlashMenu + BubbleMenu
│  └─ OutlineRail      右侧 3px 大纲指示
└─ StatusBar           保存状态 / 历史入口
```

### 视觉验收

1. Playwright 启动打包版 Electron，固定 1470×1164、DPR 1.565。
2. 载入 `docs/ref/fixture-workspace/`（原文内容与截图一致）。
3. `pixelmatch` 对比，输出差异图与相似度。
4. 阈值：首屏 ≥ 99.0%，差异只允许在抗锯齿边缘。
5. 每次 UI 改动跑一次，差异图归档 `docs/visual-regression/`。

---

## 9. 里程碑

| # | 里程碑 | 内容 | 验收 | 工作量 |
|---|---|---|---|---|
| M0 | 骨架 + 主题管道 | monorepo、electron-vite、`hiddenInset` 窗口、token → CSS 变量链路、主题预设、禁写死 lint、截图 diff 流水线 | 空白窗口交通灯/顶栏与原图重合；改 `theme.json` 能实时换色换宽 | 1.5 天 |
| M1 | 工作区与侧栏 | 打开文件夹、扫描成树、页面 CRUD、拖拽排序嵌套、图标、⌘K/⌘P | 200+ 页笔记库操作流畅，树与磁盘始终一致 | 3 天 |
| M2 | 块编辑器 | TipTap schema、18 种块、行内样式、斜杠菜单、拖拽手柄、BubbleMenu、图片粘贴、代码高亮、表格 | 截图文章完整录入且 diff 达标；块操作手感接近 Notion | 6–8 天 |
| M3 | 持久化 | frontmatter、MD 序列化、原子写、watch、本地版本历史、崩溃恢复 | 杀进程不丢字；外部改文件实时同步；round-trip 全绿 | 3 天 |
| M4 | 主题编辑与设置 | 外观面板、明暗切换、主题导入导出、自定义 CSS | 不改代码即可把界面调成任意配色/字号；改完 diff 仍可通过 | 2 天 |
| M5 | 打磨 | 多标签、快捷键全套、菜单栏、空状态、hover/动画细节 | 连用 2 小时不崩；无原生控件露出 | 3.5 天 |
| M6 | 打包 | electron-builder、universal dmg、iconset、签名公证 | 双击安装可运行；签名后不弹 Gatekeeper 警告 | 2 天 |

合计 **约 21 个工作日**。M0–M3 完成即"可用"，M5 之后才"好看且顺手"。
依赖：M0 → M1 → M2 → M3 串行；M4 可与 M3 并行；M5 依赖 M2；M6 最后。

---

## 10. 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| Markdown 有损导致"编辑一次就变形" | 高（毁数据） | round-trip 属性测试作 CI 门禁；未知语法原样透传，宁可不渲染也不丢 |
| TipTap 复刻手感的工作量被低估 | 高（进度） | M2 首日做 spike：3 种块 + 拖拽手柄，评估差距再定 18 种块范围 |
| 主题系统做成"能改但很难改" | 中 | token 只暴露组合层面（颜色/字号/尺寸），不做任意 CSS 编辑器；自定义 CSS 作为逃生口 |
| 大仓库（>2000 页）扫描/搜索慢 | 中 | 侧栏虚拟化 + 增量索引（mtime 比对）+ worker 建索引 |
| 图片进目录导致膨胀 | 中 | 内容哈希命名 + 单图上限（默认 10MB） |
| 签名/公证缺 Apple 账号 | 低 | 先出未签名 dmg，文档写清 `xattr -dr com.apple.quarantine`；账号到位再 notarize |

---

## 11. 已确认

1. 壳：**Electron**
2. 编辑器：**TipTap 3 + 自研块 schema**
3. 同步：**本期纯本地**，git 留到阶段 2（数据格式已就绪）
4. 样式：**可调主题**，默认预设复刻截图
