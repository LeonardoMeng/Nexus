# 学习者模型（harness）

整个应用是一个学习助手，Markdown 是知识的形式。"这个人"和"知识"属于 harness，放在 `renderer/src/learner/`；复习方式（题目、排期、评分）属于插件，比如 Learn。

## 数据

```
.nexus/learner/                    harness（跟着 git 走）
  points.json  topics.json         共享：知识点、主题（挂在笔记页面的标题上）
  users/<id>/
    profile.json                   身份（含 inheritedFrom）
    state.json                     每个知识点的掌握度 {mastery, evidence, lastSeenAt}
    evidence.jsonl                 每次表现：{pointId, score 0–5, at, source, detail?, ref?}
    memory/                        记忆与每日整理（见 PLUGIN-LEARN.md v0.8/v0.9，现属 harness）
```

主进程把数据 IPC 的 id `nexus.learner` 映射到 `.nexus/learner/`（插件 id 不能带点，所以插件拿不到）。对话仍在本机 `~/.nexus/chats/`。

## 掌握度

只由证据推出：每条证据按 `updateMastery`（`learner/mastery.ts`，移动平均 α=0.3）更新。来源是插件 id（`learn`）或 `chat`。插件只能 `report` 证据，不能直接写掌握度。agent 的判断以后走提议（A2），采纳后才成为证据。

薄弱点：有证据的知识点中，掌握度 < 0.6，或最近 3 次里有低于 3 分的；再加上记忆里"误解"一节有条目、状态为 active 的知识点。按原因数和掌握度排序。

## learner API

插件通过 `PluginHostApi.learner` 使用（`learner/api.ts`），每次调用都指向当前工作区：

- `points.list/get/find/onPage/upsert/remove`、`topics.list/upsert/remove`
- `state(ids?)`、`evidence({pointId?, since?, limit?})`、`weakPoints({limit?, pageRel?})`
- `report(evidence[])`：source 默认是调用方插件 id，返回新的掌握度
- `memory.recall(ids)`、`memory.note(text, pointId?)`（进 inbox，标 `plugin:<id>`，每日整理时处理）
- `identity.rename/others/inherit/inheritedFrom/hasOwnProgress/isPrivate/setPrivate`
- `onChange(listener)`

插件还能用 `ui.open('learner-settings' | 'memory' | 'points' | 'topics')` 打开 harness 的页面。

插件可以在 `PluginDefinition.topicActions` 里声明主题上的按钮（Learn 声明了"练习"）。harness 的主题页给每个主题显示这些按钮，点了就用 `openPlugin(id, screen, { topic: <主题 id> })` 打开插件的那一屏，插件从 `useApp().pluginArgs` 读到主题。

## harness 自己的部分

- 导师（`nexus.tutor`）是 Chat 的默认 agent；工具 `find_points`、`learner_state`、`weak_points`、`recall`、`search_memory`、`remember`、`search_chats`。
- 提议（`propose` 工具）：导师不直接改任何东西。`suggest_note_addition`（给笔记补一段）、`propose_progress`（对话里答题的 0–5 分）、`propose_point`（单个新知识点）、`propose_import`（一批主题和知识点，格式和手动 JSON 导入相同，采纳后走同一套导入合并逻辑，见 `learner/importFormat.ts`）在 Chat 里显示成卡片（Learn 还通过 `harness.tools` 提供 `propose_questions`：按题库导入格式、带得分点提议题目，采纳后写进 Learn 的题库；Learn 的界面和工具共用一个 store（`sharedLearnStore`），所以不会互相覆盖），学习者点「采纳」才执行：补进笔记、记成 `source: 'chat'` 的证据、新增知识点。决定会在下一条消息里告诉导师。工具的 `proposal.view/accept` 决定卡片内容和采纳后的动作。
- 每条回答下面有「追加到笔记」（对话绑定了笔记时）和「存为新笔记」。
- 对话右上角的「重放」：在新对话里按顺序重新问一遍原来的问题，用的是现在的提示词、工具和记忆，方便调提示词时对比前后的回答。
- 每个 agent 的系统提示都带上记忆（总览、画像、相关知识点页），和插件自己的上下文合计不超过预算的 10%。
- 每日整理用 harness 的模型（Chat 设置），读所有对话、inbox（含插件的笔记）和上次以来复习中答错的证据。
- Chat 侧栏："我的记忆"、"知识点"、"主题"（`knowledge/`：表格、主题树、导入、新建对话框；掌握度一列来自证据，旁边是证据条数和最近一次）；Chat 设置：模型、预算，以及学习者（名字、id、不提交我的记录、继承）。

## 身份、隐私、继承

- "不提交我的记录"只在 Chat 设置里开关，作用于 `.nexus/learner/users/<id>/`；Learn 初始化时让自己的 `users/<id>/` 跟随。
- 继承：harness 复制掌握度和证据（不复制记忆），并在 profile 记下 `inheritedFrom`；Learn 初始化时看到它，且自己的目录还空，就复制对方的排期、作答记录、复习日志和设置。

## 迁移

`.nexus/learner/points.json` 不存在时，从 `.nexus/plugins/learn/` 复制一次：知识点、主题、每个人的掌握度（来自 Learn 的 `state.json`，含 v1 写在共享文件里的情况）、复习日志转成证据、`users/<id>/memory/`。Learn 的旧文件不删。

## 测试

- `npm run test:learn`：`scripts/learner-test.mjs`（harness + Learn 一起：分工、证据与掌握度、薄弱点、多人、继承、隐私、迁移）以及 Learn 原有的排期、主题、练习测试。
- `npm run test:memory`：记忆和每日整理。

## 前置知识

知识点可以带 `prerequisites`，存的是其他知识点的 id，表示要先懂哪些点。
- 导入格式里按名字或别名写（`"prerequisites": ["Self-Attention"]`），可以指向同一批导入的点；`planImport` 负责把名字转成 id，找不到的名字会丢掉。同名合并时，前置取并集。
- 「知识点」页：表格多一列「前置知识」；新建知识点时可以选前置。
- `weak_points` 会给每个薄弱点附上 `shakyPrerequisites`（掌握度低于 0.6 或从没有证据的前置），`learner_state` 和 `find_points` 也会列出前置。导师的提示词要求：学习者卡住时，先查前置，而不是把同一个点再讲一遍。

