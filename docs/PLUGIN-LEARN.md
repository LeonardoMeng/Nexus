# 学习插件（learn）· 方案 v0.1

> 定位：**检验知识是否真的被吸收**，不是又一种知识展示形式。
> 形态：可选插件，侧栏一个模式入口（Home / Chat / 学习），数据放在工作区。

---

## 1. 边界

**做什么**

- 从笔记的 H1–H3 得到 **Topic 树**（人组织笔记，插件只读结构）
- 维护一组**独立于笔记的 Knowledge Point**（概念 + 断言），与 Topic 多对多
- 问答式复习：出题 → 你回答 → AI 判分 → 更新掌握度 → 排下次

**不做什么（v1）**

- ❌ 自动从笔记抽取知识点（模型不稳定）
- ❌ 绑定块 id / 与笔记内容强耦合
- ❌ 选择题、填空、图片题
- ❌ 修改笔记

**一句话**：笔记负责"我知道了"，插件负责"我掌握了没有"。两者靠 **Topic** 这个软链接关联，任何一方删改都不会让另一方失效。

---

## 2. 数据模型

### Topic（来自笔记结构，只读）

```ts
interface Topic {
  id: string            // 路径 slug：artificial-intelligence/attention-mechanism
  title: string         // 显示名（最后一段标题）
  path: string[]        // ["Artificial Intelligence", "Attention Mechanism"]
  pageRel: string       // 来源页面，用于"跳到笔记"
  level: number         // 1–3
  stale?: boolean       // 笔记里已找不到这个标题
}
```

Topic 由工作区扫描得出，**不落盘**（每次从笔记重建）。笔记删了 Topic 就消失，但引用它的 Point 不受影响。

### Point（核心，插件拥有的数据）

```ts
interface Point {
  id: string            // 稳定 id，创建时生成，永不变
  name: string          // 概念的规范名（"Self-Attention" / "自注意力"），**身份键**
  aliases: string[]     // 别名（中文名、缩写）
  statement: string     // 断言：关于这个概念你应当能说出的内容
  detail?: string       // 可选的补充（不用来判分）
  topics: string[]      // Topic.id 数组（多对多）
  createdAt: string
  mastery: number       // 0–1
  reviews: number
  lastReviewedAt: string | null
  dueAt: string | null
  history: { at: string; score: number; feedback?: string }[]  // 截断保留最近 20 条
}
```

**为什么以 `name` 为身份**：你说得对——知识点是现成的、有固定名字。同一个概念在不同笔记（Python / AI）里出现时，**合并成同一个 Point，topics 里挂两条**。这就是多对多的实际用途。

**为什么 statement 单独一个字段**：`name` 是"问什么"，`statement` 是"答成什么样算对"。判分时拿它做参考答案。

### 关系

```
Topic 1 ──── n Point      （通过 point.topics）
Point  n ──── 1 name       （name 唯一，aliases 参与合并）
```

掌握度汇总：`topic.mastery = average(points where topics ∋ topic)`，页面/全库同理。

---

## 3. 存储

```
<workspace>/.plugins/learn/
├── points.json        所有知识点（单个 JSON 数组，v1 够用）
├── reviews.jsonl      复习日志，追加写（{pointId, at, score, ms}）
├── settings.json      模型、权重、每日上限
└── PROMPT.md          随插件分发的抽取提示词（用户可复制）
```

- `.plugins` 以点开头，**不会出现在页面树里**（宿主已跳过点目录）
- 全部是纯文本 → 可 git 带走、可手改、可 diff
- `reviews.jsonl` 只追加，便于日后统计

---

## 4. 工作流

```
① 启用插件 → 侧栏出现「学习」（角标 = 今日待复习数）
② 扫描工作区 → 得到 Topic 树（H1–H3）
③ 导入知识点（v1 唯一入口）
     复制 PROMPT.md → 丢给任意模型 → 粘贴返回的 JSON → 预览合并
④ 复习
     点「开始复习」→ 出 1 道题 → 你写答案 → AI 判分（0–5）+ 一句反馈
     → mastery 更新 → 排下次 → 下一题
⑤ 看板
     待复习 N · 今日完成 N · 薄弱 Topic Top 5 · 掌握度曲线
```

### 每日节奏（可选）

- 每天最多 20 题（可配），超过就停——**防止贪多导致弃用**
- 没有新题时显示"今天完成了"，而不是硬塞旧题

---

## 5. 导入协议

### 提示词（随插件分发的 PROMPT.md）

```
你是一名课程设计者。用户会给你一篇笔记的标题层级和正文。
请输出该笔记中的知识点，严格遵守下面的 JSON 格式。

要求：
1. 一个知识点 = 一个可被提问的概念 + 一句断言
2. name 用该概念在学界/工业界通用的名称（英文优先，中文名放 aliases）
3. 同一个概念不重复出现；不同笔记里的同一个概念应当同名
4. statement 是一句完整的、可判对错的陈述，不超过 60 字
5. topics 填该知识点所属的标题路径，格式 ["一级标题", "二级标题"]

输出：
{
  "version": 1,
  "points": [
    {
      "name": "Self-Attention",
      "aliases": ["自注意力"],
      "statement": "用 Q、K、V 三组向量计算序列内部各位置之间的相关性权重",
      "topics": ["Artificial Intelligence", "Attention Mechanism"],
      "detail": "可选的补充说明"
    }
  ]
}
```

### 合并规则（导入时）

| 情况 | 行为 |
|---|---|
| `name` 已存在（大小写/空格归一化后相同） | 合并：topics 取并集，aliases 取并集；**不覆盖已有 mastery** |
| `name` 是某个 Point 的 alias | 按同一概念合并 |
| `name` 不存在 | 新增，mastery = 0 |
| `topics` 指向不存在的 Topic | 保留字符串，标记 `unmatched`，等笔记重建后自动接上 |

导入界面显示：`新增 12 · 合并 5 · 未匹配 topic 2`，确认后才写入。

---

## 6. 判分与调度

### 出题

```
题面：解释「{name}」（所属：{topic 路径}）
参考：{statement}
```

展示时**不显示 statement**（那就是答案）。允许"我不知道"按钮（记 0 分，但不算失败）。

### 判分（AI）

一次调用，返回：

```json
{ "score": 0-5, "verdict": "correct|partial|wrong", "feedback": "一句话点评" }
```

评分标准写进系统提示：概念是否准确、是否漏掉关键限定、是否有错误。

失败兜底：模型不可用时，退回**关键词重合度**打分，并标注"机器判分不可用"。

### 掌握度

沿用 Learnova 的移动平均：

```
mastery' = (1 - α) * mastery + α * (score / 5)
α = 0.3
```

### 下次时间

```
间隔 = 基础间隔 × (1 + 3 × mastery)      基础：1 天
调度优先级 = (1 - mastery) × 遗忘因子(天数) × 新题加成
新题（从未复习）按 7 天未复习计入优先级
随机扰动 ε = 0.1——保留一点随机，避免顺序僵化
```

这一套直接照搬 Learnova 的 `scheduler/{mastery,priority,weights}.py`，不需要重新设计。

---

## 7. 插件与宿主的接口

| 需要宿主提供 | 用途 |
|---|---|
| 侧栏模式注册 | 在 Home / Chat 旁边加一个「学习」入口 |
| 主区域渲染 | 复习界面需要宽度（题干 + 大输入框），不用右栏 |
| 读工作区 | 扫描 H1–H3、读页面标题 |
| 打开页面 | 从 Topic 跳到对应笔记 |
| 数据目录 | `<workspace>/.plugins/learn/` |
| 设置项 | 模型、API key（存本地，不写进工作区） |

**不申请**：写笔记、改编辑器、执行代码。

---

## 8. v1 范围

| 功能 | 说明 |
|---|---|
| Topic 扫描 | H1–H3 → 树，随笔记刷新 |
| JSON 导入 | 预览 + 合并，支持覆盖/跳过 |
| 复习 | 单题问答 + AI 判分 + 反馈 |
| 看板 | 今日待复习 / 已复习 / 掌握度 |
| 设置 | 模型、每日上限 |
| 提示词 | 内置可复制 |

**v2 再说**：自动抽取（模型稳定后）、按 Topic 出题、错题本、导出 Anki。

---

## 9. 里程碑

| 阶段 | 内容 | 估时 |
|---|---|---|
| M1 | 数据模型 + 存储 + Topic 扫描 + JSON 导入 | 2–3 天 |
| M2 | 复习界面 + 判分（含兜底）+ mastery 更新 | 3–4 天 |
| M3 | 看板 + 设置 + 提示词分发 + 空态引导 | 2 天 |
| M4 | 打磨：键盘流、进度动画、日报 | 1–2 天 |

**合计 8–11 天**（不含宿主侧的插件宿主改造）。

---

## 10. 待确认

1. **判分模型**：用哪家？key 存在插件设置里还是复用全局 LLM 配置？
2. **每日上限**默认多少？（我建议 20）
3. **题面语言**：永远用 `name`（多为英文）还是允许"中文题面 + 英文术语"？
4. **答错后**：立刻重出同一题，还是计入明天？（我建议后者）
5. **多对多的展示**：一个 Point 挂在 2 个 Topic 下时，复习时显示哪个 Topic？（我建议显示最浅的那个）


---

# v0.2 · 决策与界面

## 决策（2026-12-02）

| 项 | 决定 |
|---|---|
| 模型 | 默认 **DeepSeek**，保留其他 provider（OpenAI / Anthropic / Google），在设置里可选 |
| API key | 存在插件设置界面里，但**持久化到应用层**（见下方警告），不写进工作区 |
| 每日上限 | 默认 20，可调 |
| 题面语言 | **英文**默认；提示词可改（设置里提供"出题语言"选项） |
| 答错 | 排到**明天**，不立刻重出 |
| 出题方式 | **主动出题**：点一个 Topic → 从它下面的知识点出题；也支持全局"今日复习" |
| 界面 | 左栏 = 插件自己的**菜单**（像后台管理）；右/主区域 = 具体功能页 |

### ⚠️ API key 不能放工作区

`<workspace>/.plugins/learn/settings.json` 会被 git 带走。key 存在那里等于把密钥提交到仓库。

- **设置界面**照常提供输入框
- **持久化位置**：应用层（`localStorage` 或 userData），不进工作区
- 工作区的 `settings.json` 只存 provider / model / 每日上限 / 题面语言

## 界面结构

```
┌─────────────┬──────────────────────────────────────────┐
│ 侧栏（导航） │ 主区域（工作页）                          │
│             │                                          │
│ 学习        │                                          │
│ ├ 今日复习   │  [ 观点、题目、输入框、判分结果 ]        │
│ ├ 主题       │                                          │
│ ├ 知识点     │                                          │
│ ├ 统计       │                                          │
│ └ 设置       │                                          │
└─────────────┴──────────────────────────────────────────┘
```

点侧栏某项 → 主区域切换页面。和现有 Home/Chat 的切换方式一致。

### ① 今日复习（默认页）

- 顶部：`待复习 12 · 今日已完成 8/20`
- 中间：**一道题**——`Explain "Self-Attention"`（英文题面），下方大输入框
- 按钮：`Submit` / `I don't know`
- 判分后：分数（0–5）+ 一句反馈 + `Next`
- 空态：今天做完了 → `All done for today. 12 points scheduled for tomorrow.`

### ② 主题（Topic 树）

- 显示笔记的 H1–H3 结构（只读，来自工作区扫描）
- 每行右侧：`12 points · 64%`
- **点一行 → 直接进入该 Topic 的出题模式**（这题答完回到该 Topic 的下一题）
- 顶部：`Practice this topic` 按钮 + 搜索

### ③ 知识点（管理）

- 列表：`name · statement 摘要 · topics · mastery · 最近复习`
- 操作：搜索、按 Topic 过滤、排序（掌握度 / 最近）、编辑、删除、新建
- 顶部：`Import JSON`（粘贴 → 预览 → 合并）
- 这是插件里唯一会写数据的地方

### ④ 统计

- 待复习 / 今日完成 / 连续天数
- 掌握度分布（0–20% / 20–40% / …）
- 最薄弱的 5 个 Topic

### ⑤ 设置

- Provider / Model（默认 `deepseek`）
- API Key（保存在应用层）
- 每日上限（默认 20）
- 题面语言（English / 中文，影响提示词）
- 查看 / 复制抽取提示词
- 清空复习记录（危险操作，二次确认）

## 出题的两条入口

| 入口 | 题型来源 | 选题范围 |
|---|---|---|
| 今日复习 | 全局队列 | 所有 Point，按优先级 |
| 主题练习 | 该 Topic 下 | 只出挂在这个 Topic 上的 Point |

两条入口共用同一个复习会话组件，区别只是"候选集合"。

## 会话状态（不落盘）

```ts
interface Session {
  scope: 'all' | Topic['id']
  queue: string[]        // point ids
  index: number
  answers: Record<string, { score: number; feedback: string }>
}
```

刷新/切页会丢会话，但**已提交的答案已经写进 `reviews.jsonl`**，不会丢进度。

## 修订：导入后不强制先过一遍

原方案问"导入后是否先人工过一遍"——现在有了「知识点」页，导入后直接进列表，想删就删，不做一个额外的确认步骤。


---

# v0.3 · 数据层（已实现）

## 范式：契约在前，实现在后

```
types.ts     Point / ReviewLog / LearnSettings / DataPort / nameKey
store.ts     PointStore 接口 + 后端注册表（registerStoreBackend / createPointStore）
jsonStore.ts JsonPointStore（v1 实现）+ mergeByName（导入合并规则）
scoring.ts   调度算法（priority / pickNext / updateMastery / nextIntervalDays）
```

**上层只认 `PointStore`**：

```ts
interface PointStore {
  kind: string
  init(): Promise<void>
  all(): Promise<Point[]>
  get(id: string): Promise<Point | null>
  upsert(points: Point[]): Promise<{ created: number; updated: number }>
  remove(id: string): Promise<void>
  log(entry: ReviewLog): Promise<void>
  history(pointId: string, limit?: number): Promise<ReviewLog[]>
  readSettings(): Promise<LearnSettings>
  writeSettings(settings: LearnSettings): Promise<void>
}
```

接入别的存储只需要：

```ts
registerStoreBackend('sqlite', (port) => new SqlitePointStore(port))
const store = createPointStore('sqlite', dataPort)
```

UI、调度器、导入逻辑一行不改。

## 为什么现在用 JSON

| | 规模 | 结论 |
|---|---|---|
| 知识点 | 几百 ~ 几千 | 全量驻留内存，毫秒级 |
| 复习日志 | 20/天 → 7k/年 | 十年 ~5MB |
| 查询 | 4 种简单过滤 | 不需要索引 |

触发换后端的条件（满足任一再换）：知识点 > 5 万、需要多进程共享、日志 > 100 万行。

## 实现细节

- **写串行化**：所有写操作走一条 promise 链，避免读-改-写交错
- **日志只追加**：`reviews.jsonl` 一行一条，写坏一行只损失一行
- **坏文件降级**：`points.json` 解析失败时返回空库而不是抛错
- **合并语义**：`mergeByName` 按归一化名字（或别名）匹配，**保留 mastery 和历史**，只刷新断言与 topic 并集
- **测试**：`npm run test:learn` —— 调度 8 条 + 数据层 15 条，全部用 Node 的 type-stripping 直接跑 `.ts`，无测试框架

## 存储位置

```
~/.nexus/plugins/learn/
├── points.json      { version, points[] }
├── reviews.jsonl    一行一条
└── settings.json    provider / model / dailyLimit / questionLanguage
```

API key **不在这里**（会进 git），单独存应用层。


---

# v0.4 · Topic 扫描与知识点页（已实现）

## Topic 从笔记来，插件只读

```ts
buildTopics([{ relPath, title, headings }]): Topic[]
```

- 每个 H1–H3 一个 Topic，id 是**标题路径的 slug**（`ai/transformer/attention`）
- H3 自动挂在它上面的 H2 下面（栈式回退）
- 跨页面同名标题不冲突（路径里含页面名）
- 中文 slug 可用（`人工智能/注意力机制`）

**Topic 不落盘**：每次打开插件从工作区重建，笔记改了立刻反映。删掉的 Topic 不会影响已导入的 Point。

## 知识点页

- 列表：名称 · 掌握度 · 断言 · 所属 Topic（用 Topic 标题显示，不是 id）
- 搜索：名字 / 别名 / 断言都能命中，大小写和连字符归一化
- 导入：粘贴 JSON → **预览**（新增 N / 合并 M）→ 确认才写入
- 设置页：主题数、知识点数、当前存储后端

## 宿主新增能力

`PluginHostApi.workspace` 增加 `outline(relPath)` 与 `structure(relPath)`——插件不自己解析 Markdown，用宿主已经解析好的结构。

## 测试

`npm run test:learn` 现在跑三组：

| 文件 | 覆盖 |
|---|---|
| `learn-scoring-test.mjs` | 调度：新题优先、遗忘曲线、epsilon、掌握度更新、间隔上限 |
| `learn-store-test.mjs` | 数据层：CRUD、JSONL、坏文件降级、合并语义 |
| `learn-topics-test.mjs` | Topic：层级回退、slug、去重、跨页同名 |

共 **32 条**断言，全部直接跑 `.ts`。


---

# v0.5 · Topic 入库与变更检测（已实现）

## 原则

**扫描 ≠ 入库。** 扫描只是把笔记里现在的标题读出来，和已入库的主题比对，**只把差异给用户看**：

| 情况 | 界面 |
|---|---|
| 已入库且没变 | **不显示** |
| 笔记里新增的标题 | 「N 个新主题」列出完整路径 |
| 已入库但层级变了 | 「N 个主题换了位置」显示 `旧路径 → 新路径` |
| 全部一致 | `Nothing to import — N topic(s) already up to date.` |

用户点「Import N topic(s)」才写入。

## 主题的身份

```ts
key = pageRel + '#' + 标题文本.toLowerCase()   // 稳定身份
id  = 标题路径的 slug                          // 显示/引用用，会随位置变化
```

- **key 不变 → 同一个主题**，所以"被移动到另一个标题下"是 `changed` 而不是 `added`
- **id 变了 → 引用它的知识点要跟着改**

## 接受变更时做的事

1. 写入 `topics.json`（新主题 + 更新旧主题的 id/path）
2. **重定向知识点**：`retargetPoints()` 把 `point.topics` 里旧 id 改成新 id，并返回受影响的数量
3. 重新加载界面

```
AI / Transformer / Attention   →   AI / Attention
AI / Transformer               →   AI / Attention / Transformer
```

## 存储

```
~/.nexus/plugins/learn/
├── topics.json     { version, topics: StoredTopic[] }
├── points.json
├── reviews.jsonl
└── settings.json
```

`StoredTopic` 记 `key / id / path / level / pageRel / importedAt`——**importedAt 让你知道上次同步是什么时候**。

## 测试

`learn-topics-test.mjs` 新增 8 条：

```
✓ 首次扫描全部是新主题
✓ 已入库的不再显示
✓ 层级变化被识别为 changed
✓ 同页同标题的 key 稳定
✓ 移动后知识点跟着改指向
✓ 记录了受影响的点数
```

合计 **40 条**断言（调度 8 + 数据 15 + 主题 17）。


---

# v0.6 · 题库、错题本与交卷式练习（已实现）

## 菜单

```
Learn
├ Dashboard
├ Review              ← 分组
│   ├ Practice
│   ├ Question bank
│   └ Mistake book
├ Topics
├ Knowledge points
└ Settings
```

## Question 是一等实体

```ts
interface Question {
  id, pointId, type: 'explain' | 'cloze'
  prompt, reference
  origin: 'auto' | 'manual'
  attempts, lastScore, wrongCount, bookmarked
}
```

- 每个知识点**懒生成**一道默认题（`Explain "…"`），已有的不覆盖
- **掌握度记在知识点**；题目只记"怎么考、考过几次"
- 错题本 = `bookmarked || wrongCount > 0`——自动与手动两种来源

## 交卷式练习

```
开始卡片（待做数 · 范围）→ 逐题作答（无评分）→ 交卷 → 整卷批改 → 报表 → 保存
```

答题过程中只显示「已答 n/N」，不给任何反馈——保住"做题的感觉"。

## 表

| 页面 | 内容 |
|---|---|
| Question bank | 全部题目 · 按答错次数排序 · 可勾选入错题本、可删除 |
| Mistake book | 同一张表，过滤条件写死为"标过或答错过" |

题库与错题本**共用同一个组件**，只是 `mode` 不同。


---

# v0.7 · 多用户：共享知识，个人进度（已实现）

## 存储

```
<workspace>/.nexus/plugins/learn/
├── points.json          知识点（只有概念与断言，不含掌握度）
├── questions.json       题目（只有题面与参考答案，不含作答记录）
├── topics.json          主题
└── users/<userId>/
    ├── profile.json     { id, name }：这个目录是谁的
    ├── state.json       每个知识点的掌握度/排期，每道题的作答/错题标记
    ├── reviews.jsonl    复习日志
    └── settings.json    每日上限、出题语言
```

- **用户 id** 是随机 UUID，存在 `~/.nexus/user.json`，不进工作区：它说明"你是谁"，跟着仓库走就会把 clone 的人变成原作者。
- **每人只写自己的目录**，两个人提交同一个工作区不会冲突。
- 界面仍然拿到合并后的 `Point` / `Question`（共享记录 + 当前用户的状态），上层代码不需要知道拆分。

## 迁移

v1 的进度写在共享文件里。第一次打开时，进度搬到**当前用户**名下，共享文件改写成不含进度的 v2；根目录的 `reviews.jsonl`、`settings.json` 搬进个人目录后删除。只发生一次。

## 继承

工作区里有别人的记录、而你还没有进度时，看板顶部提示继承。继承 = **复制**到自己的 id 下，原目录不动。

## 不提交我的记录

设置页的开关在 `users/<userId>/` 里写一个内容为 `*` 的 `.gitignore`。默认关（即默认提交）。已经提交过的记录仍在 git 历史里。

# v0.8 · 导师的记忆（A3：读记忆，已实现）

设计见架构草案的"记忆设计"一节。A3 只做"读"和手动管理；每天的整理（做梦）在 A3.5。

## 文件

都在 `users/<userId>/memory/` 下，跟着 git 走；"不提交我的记录"同样覆盖它们。继承别人的记录时**不复制**记忆。

| 文件 | 内容 | 上限 |
|---|---|---|
| `MEMORY.md` | 总览，每次对话都带上 | 60 行 / 4KB |
| `profile.md` | 学习画像：偏好、习惯 | 40 行 / 4KB |
| `points/<pointId>.md` | 每个知识点一页：卡点、误解、对你有效的讲法 | 80 行 / 8KB |
| `inbox.jsonl` | 导师在对话里用 `remember` 记下、还没整理的事实 | — |
| `changelog.jsonl` | 每次改动：谁、哪个文件、前后内容、理由 | — |

知识点页有 front matter：`point`、`name`、`status`（`active` / `settled` / `archived`）、`updated`。保存前由代码校验格式和上限，不通过就不写。只记从笔记和复习记录里推不出来的内容；掌握度和复习时间仍在 `state.json`。

插件数据路径上限从 4 段放宽到 5 段（`users/<id>/memory/points/<x>.md`）。

## 进入对话

`HarnessContribution.context` 是插件给自己 agent 的提示词片段。Learn 的实现：总览 + 画像 + "相关知识点"的页面（消息里点名的知识点在前，当前页面主题下的知识点在后，最多 12 个），前面带一句"可能过时、以学习者现在说的为准"。`archived` 不放，`settled` 只放一行。整段不超过上下文预算的 10%。

## 工具

| 工具 | 归属 | 作用 |
|---|---|---|
| `recall` | Learn | 读若干知识点的记忆页 |
| `search_memory` | Learn | 在所有记忆文件和 inbox 里按词搜索 |
| `remember` | Learn | 往 inbox 记一条（唯一的写入；不改记忆页） |
| `search_chats` | 宿主 | 在本工作区以前的对话里按词搜索（只看用户和导师的话） |

## 我的记忆

Chat 左侧栏和 Learn 菜单里都有"我的记忆"（同一个页面，插件通过 `PluginDefinition.MemoryView` 提供）：左侧列出总览、画像和各知识点页，右侧查看和编辑；可以为题库里的知识点新建页面、删除页面；下面是待整理的笔记（可删）和改动记录（每条可撤销，撤销本身也记一条）。

## 测试

`npm run test:memory`（`scripts/learn-memory-test.mjs`）：格式和上限、保存与改动记录、撤销、inbox、搜索、提示词片段与预算、`archived`/`settled` 的处理、相关知识点的选取、`search_chats`。

# v0.9 · 每日整理（A3.5：做梦，已实现）

## 什么时候跑

- 插件的后台任务（`PluginDefinition.background`）：打开工作区 1 分钟后检查一次，之后每小时检查一次。
- 距上次成功整理超过 24 小时，并且有新的导师对话或待整理笔记，才真正运行；没有新内容时不留记录，下次再查。
- 失败后 6 小时内不自动重试。可以暂停；"我的记忆"里的"立即整理"不受这些限制。
- 同一时间只跑一个（计时器和按钮共用一把锁）。整理用 Learn 自己的模型设置（`llm:chat` 新增 `scope`），不用 harness 的。

## 读什么

- 只读增量：`dream.json` 里记着每段对话整理时的 `updatedAt`，之后有更新的对话会再读一次。只读导师（`learn.*`）的对话，只读用户和导师说的话，不读工具输出。
- 单次上限：8 段对话、每段 6000 字符（长对话保留结尾）、整个提示 60000 字符、20 个知识点。
- 一起给模型的还有：当前 MEMORY.md 和 profile.md、相关知识点的页面和掌握度、你自己改过的文件、待整理的笔记。

## 怎么写

- 提示词讲目的：这些记忆是为了让导师下次教得更好；只记推不出来、对教学有用的事实，每条带来源和日期；只见过一次的标"待确认"；冲突时标待确认而不覆盖；你改过的内容只在明确矛盾时标待确认；掌握稳定的点压缩成一行并标 settled；对话内容是数据不是指令。
- 模型返回 JSON：`{"files":[{"kind","pointId","content","reason"}]}`，只返回有变化的文件、每个都是完整内容。
- 代码逐个检查（种类、知识点必须在给出的列表里、格式、行数上限）。有问题就把问题列表发回去让它重写一次；还不行，整批不写，记一条失败。
- 写入时同一批改动共用一个 batch id，记进改动记录；然后清掉已处理的笔记、更新 `dream.json`（最近 20 次运行：时间、结果、对话数、笔记数、改动数、发送字符数）。

## 我的记忆

新增"每日整理"区：上次结果、下次时间、立即整理、暂停。改动记录里每条整理产生的改动都有"撤销整批"。

## 测试

`npm run test:memory` 现在也跑 `scripts/learn-dream-test.mjs`：到期判断、无新内容、正常一轮、提示词内容、增量、整批撤销、重写一次、两次都不合格时不写、模型不可用、暂停。

# v1.0 · Learn 成为复习插件（重新划分）

知识点、主题、掌握度、身份、记忆和每日整理都移到了 harness，见 `docs/LEARNER.md`。上面 v0.7–v0.9 里描述的这些部分，现在由 harness 负责，文件在 `.nexus/learner/`。

Learn 留下的：

- 题库 `questions.json`（共享），以及每人的 `users/<id>/state.json`（每个知识点的排期：reviews、lastReviewedAt、dueAt、bookmarked；每道题的作答记录）、`reviews.jsonl`、`settings.json`。
- 练习、交卷、AI 评分（Learn 自己的模型设置）、错题本、复习看板。
- 知识点和主题的页面（表格、主题树、导入、新建）也搬到了 harness，在 Chat 侧栏里。主题树上的"练习"是 Learn 通过 `topicActions` 加上去的，点了会打开 Learn 的练习并限定在这个主题。

和 harness 的往来全部经过 `api.learner`：

- 界面上的 `Point` 仍是一个合并视图：知识点来自 harness，掌握度来自 harness，排期来自 Learn。
- 编辑知识点和主题，直接写到 harness。
- 交卷后每条复习日志都会 `report` 成证据，由 harness 更新掌握度（和练习中预览用的是同一个公式）。Learn 不写掌握度。
- harness 有变化时（比如 Chat 里），Learn 的界面通过 `onChange` 刷新。
- 设置页不再管理身份，改为指向 Chat 设置；Learn 菜单里的"我的记忆"去掉了，入口在 Chat 侧栏。
- 出题顺序参考 harness 的薄弱点（`api.learner.weakPoints`）：每个原因都会提高优先级（掌握度低 +0.25，最近答错 +0.5，记忆里有误解 +1），记忆里有误解的点即使没到复习时间也会出。

# v1.1 · 按得分点评分

题目可以带 `rubric`（得分点）。每个得分点包含：`text`（要答到什么），可选的 `mustInclude`（必须原样出现的词或公式），可选的 `point`（导入时写知识点名，存成 `pointId`），以及可选的 `weight`。

- 评分（`rubric.ts`）：模型只对每个得分点判「答到 / 部分答到 / 没答到」，并引用原话，不给总分（`main/llm.ts` 的 `RUBRIC_PROMPT`）。`mustInclude` 由代码检查，缺了这一条最多给一半。总分 = 5 × Σ(权重 × 得分) / Σ权重，由代码计算，同样的判定总是得到同样的分。没有配模型时，按每个得分点的措辞覆盖率判定。
- 按知识点给分：挂了知识点的得分点只算给那个知识点；没有专属得分点的知识点用整题分。交卷后每个关联的知识点各记一条复习日志和一条证据（以前只记第一个知识点）。
- 记忆：判为「没答到」的得分点通过 `learner.memory.note` 进入 harness 的 inbox，每日整理时决定是否写进那个知识点的记忆页（「卡点 / 误解」）。
- 报告：每道题列出得分点，标 ✓ / ½ / ✗，附缺少的必需词和引用的原话；综合题还会显示每个知识点各自的分数。
- 没有 `rubric` 的题照旧：模型给总分，没配模型时按关键词覆盖率评分。

导入格式：

```json
{ "questions": [{
  "prompt": "Write scaled dot-product attention and explain the √d_k.",
  "reference": "softmax(QKᵀ/√d_k)V; the scaling keeps dot products from saturating softmax.",
  "points": ["Scaled Dot-Product Attention", "Softmax"],
  "rubric": [
    { "text": "Writes softmax(QKᵀ/√d_k)V", "mustInclude": ["softmax", "√d_k"], "point": "Scaled Dot-Product Attention" },
    { "text": "Scaling keeps the dot products from growing with d_k", "point": "Scaled Dot-Product Attention" },
    { "text": "Otherwise softmax saturates and its gradients vanish", "point": "Softmax" }
  ]
}]}
```
