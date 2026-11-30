# 插件生态：可行性与分阶段方案

> 结论先行：**技术上可行，而且现在的架构已经踩在正确的分界线上；但不建议现在就做"生态"。**
> 建议先做 3 个低风险的扩展点（主题包、模板、导入器），把插件模型跑通，再决定要不要开放第三方代码执行。

---

## 1. 现状盘点：哪些地方天生适合插件

| 已有结构 | 位置 | 为什么好扩展 |
|---|---|---|
| 命令注册表 | `shared/commands.ts` | 命令 = `{id, labelKey, accelerator}`，菜单/快捷键/设置面板全从它生成。加一条就是加一条数据 |
| 斜杠菜单 | `editor/Menus.tsx` 的 `SLASH_ITEMS` | 已经是数组驱动，`{key, labelKey, hintKey, glyph, run(editor)}` |
| 主题 token | `packages/theme` | 三层解析（内置 → 工作区 → 运行时），主题就是一份 JSON |
| TipTap 扩展 | `editor/extensions.ts` | 数组，加节点/标记就是加一项 |
| 主进程 API | `shared/api.ts` | 渲染进程只能通过这些方法访问文件系统，天然是一层可收窄的能力边界 |
| i18n 字典 | `shared/i18n` | 插件可以只提供 en/zh 两种文本 |

**安全基线已经不错**：渲染进程 `sandbox: true` + `contextIsolation`，没有 Node。这是关键——现在没有给插件任意执行的环境，反而是好事（可以先设计好再加）。

**缺的是**：没有"注册入口"（全是写死的 import）、没有 manifest/版本概念、没有加载器、没有能力声明。

---

## 2. 插件分四层，成本和风险差一个数量级

### T0 · 声明式（纯 JSON，不执行代码）

插件就是数据：主题、模板、快捷键预设。**零安全风险**，加载器 100 行。

### T1 · 无头脚本（跑逻辑，不画界面）

读写工作区、转换文本、生成页面。**必须放进隔离进程**（`utilityProcess`）或受限 Worker，给它一个收窄的 API（只能读写工作区、不能联网除非声明）。

### T2 · 界面面板（往侧栏/页面里插 UI）

日历、看板、AI 对话。要往 React 树里挂载，**必须与主应用共用渲染进程** → 只有信任的插件能做，或者用 iframe 隔离（样式和交互都会被限制）。

### T3 · 编辑器深度扩展（自定义块）

TipTap 节点 + Markdown 序列化 + CSS。技术上等于"往我的 schema 里加东西"，版本兼容性最脆弱。

> **我的建议：T0 立刻做，T1 值得做，T2 谨慎，T3 先不开。**

---

## 3. 具体例子（按你可能的真实需求排序）

### A. 内容生产（T0/T1，最实用）

| 插件 | 做什么 | 成本 |
|---|---|---|
| **Daily Journal** | `⌘⇧D` 创建/打开 `2026-11-30.md`，套用日记模板，并在"日记"索引页加一行链接 | 小 |
| **模板库** | `/meeting` `/weekly` `/book` 插入结构化模板（含 frontmatter 字段） | 小 |
| **Import from Notion / Obsidian** | 解析官方导出包，转成本工作区结构 | 中 |
| **导出 PDF / docx** | 走系统打印或 LibreOffice | 中 |
| **AI 助手** | 选中文本 → 摘要/翻译/续写（自带 API key） | 中 |
| **网页剪藏** | 粘贴 URL → 抓正文转 Markdown 落到收件箱 | 中 |

### B. 结构增强（T1，只读为主）

| 插件 | 做什么 |
|---|---|
| **反向链接** | 全库扫描谁链接了当前页，显示成页面底部区块 |
| **标签索引** | 汇总所有 `#tag`，生成可点击的索引页 |
| **关系图** | 页面链接的力导向图 |
| **看板视图** | 扫描带 `status:` frontmatter 的页面，按状态分列（这就是"数据库"的雏形） |
| **最近/收藏过滤器** | 侧栏加一个"最近打开"小节 |

### C. 工作流（T2，需要 UI）

| 插件 | 做什么 |
|---|---|
| **日历** | 按创建日期铺页面（侧栏那个占位按钮就是给它留的） |
| **Chat / Agent** | 对话面板，把笔记当上下文（侧栏 Chat 分区是占位） |
| **番茄钟 / 专注记录** | 记到当天页面里 |

### D. 同步与备份（T1，天然适合插件）

| 插件 | 做什么 |
|---|---|
| **Git 同步** | 就是 V2 里那件事，完全可以用插件形式先验证模型 |
| **WebDAV / S3 备份** | 定时打包上传 |
| **静态站发布** | 生成 Astro/Next 站点 |

### E. 外观（T0，最容易先做）

- 主题包（Nord、Solarized、自己调的一套）
- 字体包
- 圆角/密度预设

---

## 4. 如果动手，最小可行模型

**插件目录**（放 userData，不污染笔记库）：

```
~/Library/Application Support/Notes/plugins/
└─ daily-journal/
   ├─ manifest.json
   ├─ index.js
   └─ templates/journal.md
```

**manifest**：

```json
{
  "id": "daily-journal",
  "name": "Daily Journal",
  "version": "1.0.0",
  "apiVersion": 1,
  "main": "index.js",
  "permissions": ["workspace:read", "workspace:write", "commands"]
}
```

**API 草图**：

```js
export function activate(api) {
  api.commands.register({
    id: 'daily-journal.today',
    label: '打开今天的日记',
    defaultAccelerator: 'CmdOrCtrl+Shift+D',
    run: async () => {
      const today = new Date().toISOString().slice(0, 10)
      const page = await api.pages.ensure(`${today}.md`, { title: today })
      await api.tabs.open(page.relPath)
    },
  })
}
```

**隔离方案**：

- T0 插件：直接读 JSON，主进程校验 schema
- T1 插件：`utilityProcess` 里跑，通过 `MessagePort` 暴露 `api`，只实现声明过的能力；文件访问限制在工作区根内（复用现有 `resolveInside`）
- T2 插件：先不做，或者用 `iframe` + `postMessage`（样式隔离，但体验会打折）

---

## 5. 现实问题（为什么"生态"很难）

1. **API 是承诺**。一旦第三方写了插件，你的 schema、store、TipTap 版本都不敢乱动。现在这个项目每个月都在改结构，冻结 API 太早。
2. **安全**。插件本质是任意代码；一旦能读工作区，就能读全部笔记。个人项目可以"只装自己写的插件"，但"生态"意味着你要为别人的代码负责。
3. **分发**。npm？GitHub 仓库？自己搞 registry？每个都是一摊事。
4. **调试成本**。插件崩了，用户会认为是 app 崩了。

对**一个人的项目**，最划算的形态通常是：**"可脚本化的扩展点"**，而不是"插件市场"。也就是——留 5 个钩子（命令、斜杠块、主题、导入器、导出器），让插件能用几十行 JS 挂上去，不做商店、不做沙箱版本管理。

---

## 6. 建议路线

| 阶段 | 内容 | 产出 | 估时 |
|---|---|---|---|
| **P0** | 把写死的 import 改成注册表：`commands`、`SLASH_ITEMS`、主题预设可动态注册 | 内置功能本身变成"模块"，仍不加载外部代码 | 2–3 天 |
| **P1** | T0 插件：`plugins/*/manifest.json` + 主题/模板/快捷键预设，设置面板里"已安装插件"列表 | 可以分享主题包、模板包 | 3–4 天 |
| **P2** | T1 插件：`utilityProcess` 宿主 + 能力 API（workspace/commands/ui.toast） | 能做 Daily Journal、反向链接、Git 同步 | 1–2 周 |
| **P3** | 视需求再议 T2 | — | — |

**先做哪一个"示范插件"？** 我建议 **Daily Journal**——它同时用到模板（T0）、命令（T0）、页面创建（T1），能把三层 API 都压一遍，而且你自己大概率天天用。

---

## 7. 需要你定的

1. 你要的"插件"更接近哪一类？
   - **A 内容自动化**（日记、模板、剪藏、AI）→ 走 P1 + P2
   - **B 视图与结构**（看板、日历、反向链接、关系图）→ 需要 P2 + 部分 T2
   - **C 同步与发布**（git、WebDAV、静态站）→ P2 最合适，且能顺带把 V2 的 git 做了
   - **D 只是想让外观/模板可换** → P0 + P1 就够，不用碰代码执行
2. 插件是否允许**联网**？（AI/剪藏/同步都需要，这决定了权限模型）
3. 插件放**笔记库内**（可随 git 同步、换机即用）还是 **userData**（不污染笔记）？
