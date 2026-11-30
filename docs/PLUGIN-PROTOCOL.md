# 插件协议设计：右栏面板 + 能力边界

> 目标：让「审阅 agent」和「代码运行器」这类插件各自占用**最右侧一栏**，
> 同时保证内核不被插件污染。本文先讲清 VS Code / DSH 两套机制，再给出适合本项目的协议。

---

## 一、两个生态到底是怎么"长出能力"的

### VS Code：宿主定义"菜单位置"，插件填内容

```
插件包 package.json
  ├─ contributes: { commands: [...], views: [...], menus: [...] }   ← 声明"我要贡献什么"
  ├─ activationEvents: ["onView:xxx"]                                ← 声明"什么时候激活我"
  └─ main: "./extension.js"                                          ← 真代码
        ↓ 在独立进程 Extension Host 里运行
  vscode.commands.registerCommand(...)   ← 只能通过 API 做事，碰不到 DOM
```

三个关键点：

1. **贡献点（contribution point）是宿主预先设计好的插槽**。插件不能凭空造 UI，只能说"给我一个侧边栏视图"，宿主负责渲染。
2. **代码在独立进程**。扩展崩了，编辑器还在；扩展只能通过 RPC 调 `vscode.*` API。
3. **API 是契约**。正因如此，VS Code 十年没敢乱改；代价是 API 面巨大、贡献点列表很长。

### DSH：模型是执行者，插件是"说明书 + 工具箱"

```
skill.md        → 一段指令 + 触发描述，模型自己决定要不要读
tool            → 一个带 JSON Schema 的函数，模型可以调用
client plugin   → 一个挂进 GUI 的 bundle（本项目没有这一层就用不上）
workflow        → 一段脚本编排多个子 agent
```

关键点：

1. **没有"贡献点"的概念**。能力是"模型 + 工具"涌现出来的，不是宿主预先切好的格子。
2. **加能力往往不用写代码**。写一份 skill 就等于加一门"手艺"。
3 . **权限在工具层**。工具声明需要什么，宿主决定给不给。

### 一句话对比

> VS Code 扩展的是**界面上的格子**；DSH 扩展的是**模型的手和脑**。
> 你的两个插件（审阅面板、代码运行器）都要占格子，也都要用能力 —— **所以是混合形态**。

---

## 二、不可变 / 可变：先划清这条线

这是整个设计的地基。**内核必须是不可变的**，否则插件会从缝隙里长进内核，两年后没人敢动。

### 内核（不可变，插件永远不直接碰）

| 内核件 | 为什么不能开放 |
|---|---|
| Markdown + frontmatter 文件模型、原子写、watcher | 数据格式一旦被插件改写，同步和版本历史全乱 |
| 布局外壳（顶栏 / 左栏 / 文档区 / **右栏插槽**） | 布局是产品的骨架，插件只往插槽里放东西 |
| 编辑器 schema 与序列化（TipTap ↔ markdown） | 自定义节点会破坏往返转换 |
| IPC 边界与权限裁决 | 安全边界只能有一个出口 |
| 命令注册表（唯一分发点） | 所有插件动作都要经过它，才能统计、改键、禁用 |

### 可变（插件能做的全部事情）

| 扩展点 | 形态 | 例子 |
|---|---|---|
| **右栏面板** | 声明 + 沙箱 UI | 审阅报告、代码运行器、日历、看板 |
| **命令** | 声明 + 回调 | "审阅当前页"、"运行代码" |
| **斜杠块** | 声明（插入内容） | `/meeting` 模板 |
| **主题 / 字体** | 纯数据 | Nord 配色 |
| **工具** | 函数 + Schema | `read_page`、`search`、`run_js` |
| **规则文件** | Markdown + frontmatter | `.reviews/structure.md` |

**判据**：如果某个需求无法用上表表达，那它是**内核功能**，不是插件。这条判据能挡住 90% 的"插件化冲动"。

---

## 三、两个插件的真实需求拆解

### 插件 A：审阅 agent（老师 / supervisor）

| 需要 | 对应能力 |
|---|---|
| 读当前页 / 全库 | `workspace:read` |
| 调 LLM | `net:llm` |
| 在最右栏显示问题列表 | 贡献点 `panel` + `location: right` |
| 点问题跳到正文位置 | 宿主提供的 `editor.reveal(anchor)` |
| 行内标出问题 | `ui:annotate`（可选，第一版不做） |
| 定时全库考核 | `schedule`（可选） |

### 插件 B：代码运行器

| 需要 | 对应能力 |
|---|---|
| 代码编辑器 | **宿主提供**（不要每个插件各写一个） |
| 执行 JS/命令 | `exec:js` / `exec:shell`（最危险） |
| 显示输出 | 宿主提供的输出面板 |
| 读取当前笔记里的代码块 | `editor.selection` |

**关键洞察**：B 需要的能力比 A 危险一个数量级。所以协议里**执行能力必须单独授权**，而且默认拒绝。

---

## 四、协议设计

### 4.1 Manifest

```json
{
  "id": "code-runner",
  "name": "Code Runner",
  "version": "0.1.0",
  "apiVersion": 1,
  "main": "index.js",
  "permissions": ["panel", "workspace:read", "exec:js"],
  "contributes": {
    "panels": [
      { "id": "code-runner.panel", "title": "Run", "icon": "play", "location": "right" }
    ],
    "commands": [
      { "id": "code-runner.run", "title": "运行选中代码" }
    ]
  }
}
```

宿主在**激活前**校验：manifest 里声明的贡献必须与运行时实际注册的一致，未声明的调用直接拒绝。

### 4.2 生命周期

```ts
export function activate(ctx: PluginContext): void | Promise<void>
export function deactivate?(): void | Promise<void>
```

`activate` 里只能做三件事：注册贡献、申请能力、订阅事件。**不允许**操作 DOM、不允许直接读文件（必须走 ctx.api）。

### 4.3 面板契约（宿主拥有 DOM，插件只拿到一个容器）

```ts
interface PanelHost {
  /** 宿主分配的根节点，插件只能往里挂自己的子节点 */
  root: HTMLElement
  /** 面板获得/失去焦点、被关闭时通知 */
  onVisibilityChange(cb: (visible: boolean) => void): Unsubscribe
  /** 主题变量，保证插件跟主应用同一个视觉 */
  theme: Record<string, string>
}

interface PluginContext {
  pluginId: string
  apiVersion: 1
  panels: { register(panel: PanelContribution): void }
  commands: { register(cmd: PluginCommand): void }
  pages: {
    list(): Promise<PageSummary[]>
    read(relPath: string): Promise<{ markdown: string; frontmatter: unknown }>
    write(relPath: string, markdown: string): Promise<void>   // 需要 workspace:write
  }
  editor: {
    current(): { relPath: string | null; selectionText: string }
    insertText(text: string): Promise<void>
    reveal(anchor: { relPath: string; headingText?: string; line?: number }): Promise<void>
  }
  net: {
    request(opts: { url: string; method?: string; body?: string }): Promise<{ status: number; text: string }>
  }
  exec: {
    js(code: string): Promise<{ stdout: string; error?: string }>   // 需要 exec:js
  }
  log(...args: unknown[]): void
}
```

### 4.4 隔离：三种挂载方式，按风险选

| 方式 | 安全性 | 体验 | 适用 |
|---|---|---|---|
| **同进程（渲染进程内）** | ✗ 插件能碰到整个页面 | 最好 | 只给内置面板 |
| **iframe + postMessage RPC** | ✓ 样式/脚本隔离 | 中（跨帧通信，拖拽略卡） | **第三方 UI 面板（推荐起步）** |
| **utilityProcess（无 UI）** | ✓ 独立进程 | — | 执行类、同步类、工具 |

**推荐组合**：
- 内置面板（审阅、代码运行器）→ 同进程，用好写
- 第三方面板 → iframe + RPC，宿主提供 `panel.html` 模板与主题注入
- 任何 `exec:*` / 网络 → utilityProcess，带资源限制

### 4.5 右栏布局

右栏是内核的插槽，不是插件的自由发挥区：

```
[顶栏]
[左栏: 页面树] [文档区] [右栏: 面板槽]
                        ├─ 面板标签（多个插件 → 多个 tab）
                        └─ 当前面板内容
```

宿主负责：宽度拖拽、折叠、面板切换、记住上次选择（localStorage）。
插件负责：面板内部的一切。

---

## 五、代码运行器要特别小心

`exec:js` 是这套协议里唯一的"任意代码执行"。约束建议：

1. 跑在 `utilityProcess`，不是渲染进程
2. 默认**无网络**，要联网单独授权
3. 工作目录锁死在工作区内，`resolveInside` 复用
4. 超时（如 5s）+ 输出上限（如 64KB）
5. 首次使用时弹一次确认："此插件请求执行代码，允许吗？"

审阅 agent 则**不需要**执行能力（它只需要读 + 调模型），权限天然小得多。

---

## 六、路线建议

| 阶段 | 做什么 | 为什么 |
|---|---|---|
| **P1** | 把**右栏**做成内核插槽，内置两个面板（审阅、运行器）用同一套 `PanelHost` | 先证明协议够用，**不加载外部代码** |
| **P2** | 打开"外部面板 = iframe + RPC"，manifest 校验、权限弹窗 | 此时才开始有"插件" |
| **P3** | 工具层（给 agent 用），`exec` 走 utilityProcess | 审阅 agent 升级成真正的 agent |
| **P4** | 规则文件 / 主题包（纯数据） | 零风险扩展，用户最容易参与 |

**先做 P1 的好处**：两个面板把"读数据、调模型、执行代码、渲染 UI"四种模式全压了一遍；等你真想开放第三方时，协议已经被人用过，不是纸上设计。
