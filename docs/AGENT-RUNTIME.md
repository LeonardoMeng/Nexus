# Agent 运行时（A1 · 骨架）

> 笔记是事实来源；编辑器是人的手，运行时是 agent 的手。agent 只读笔记，所有写操作走"提议与采纳"（A2）。

## 分层：宿主拥有 harness，插件往里贡献

```
宿主（Chat 是 harness 的界面）
├── 侧栏 Chat：新对话（绑定刚才打开的笔记）· 设置 · 最近的对话
├── 主区域 ChatView：一次对话 = 一份短期记忆；新对话时可改笔记和 agent
├── 主区域 ChatSettings：模型、API key、预算（harness 自己的设置）
└── renderer/src/agent/
    ├── registry.ts          harness()：宿主工具 + 每个插件的 agents/tools
    ├── loop.ts              runTurn：问模型 → 跑工具 → 回传结果 → 直到用文字回答
    ├── context.ts           buildSystem（skill + 当前页 + 规则）、fitHistory（按预算裁剪历史）
    ├── workspaceTools.ts    宿主工具：list_pages / read_page / page_outline / search_notes
    └── chatState.ts         当前对话、对话列表、预算

main/chats.ts                对话存 ~/.nexus/chats/<id>.json（本机，不进工作区；按工作区过滤）
main/llm.ts                  两套独立的模型设置：harness 存 ~/.nexus/agent/config.json（首次从 learn 的配置复制一份），learn 存 ~/.nexus/.learn/config.json（判分用）

插件 learn（通过 PluginDefinition.harness 贡献）
├── harness.ts               agent「导师」(skill) + 工具
└── agentTools.ts            find_points / learner_state（只读；每次调用新开 store，读到最新数据）

shared/agent.ts              与 provider 无关的消息/工具/回复类型
main/llm.ts chatWithModel    一次请求 → 一个 assistant 回合；key 只在主进程
```

**插件不拥有对话界面，也不共享 harness 的设置**。插件通过 harness 贡献 agent 和工具；learn 的判分用它自己的模型配置（学习 → 设置），Chat 用 harness 的（Chat → 设置）。插件声明 `harness(api) => { agents, tools }`，宿主在 Chat 里列出 agent、把所有工具汇总给循环。learn 的管理页（看板、题库、知识点…）仍在左栏的学习入口里。

## 学习者与记忆

harness 自带导师 agent（`nexus.tutor`）和学习者模型（`renderer/src/learner/`，见 `docs/LEARNER.md`）。每个 agent 的系统提示都会带上记忆，插件的上下文排在后面，两者合计不超过预算的 10%。

## 插件的上下文

插件除了 agents 和 tools，还可以给 `context(input)`：为**自己的** agent 在系统提示里加一段（Learn 用它放导师的记忆）。顺序是 skill → 插件上下文 → 当前页面 → 规则；插件上下文最多占上下文预算的 10%，页面最多一半。宿主另有 `search_chats`，在本工作区以前的对话里搜索。

## 模型适配

| Provider | 工具调用 | 说明 |
|---|---|---|
| DeepSeek / OpenAI | ✓ | OpenAI 兼容格式（`tools` / `tool_calls` / `role: tool`） |
| Anthropic | ✓ | `tool_use` / `tool_result` 块，连续结果合并进一个 user 回合 |
| Google | ✗ | 暂不支持，返回明确错误 |

A1 不做流式输出，一次请求返回完整回合。

## 预算（Chat → 设置，保存在本机）

| 项 | 默认 | 作用 |
|---|---|---|
| 每条消息最多工具调用次数 | 8 | 超出后每个调用都回"预算用完，请直接回答"；模型请求数硬上限 = 该值 + 2 |
| 每次请求最多发送字符数 | 24000 | 系统提示里当前页最多占一半；历史从最旧处裁剪，且总从用户消息开始 |
| 每次对话最多消息数 | 30 | 到达后提示开新对话 |

## 测试

`npm run test:agent`：用脚本化的假模型覆盖回答、工具回传、未知/异常工具、预算拒绝、强制停止、模型错误、轮数上限、历史裁剪、系统提示组装。
