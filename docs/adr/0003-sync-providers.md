# ADR-0003 · 同步渠道与「只能选一个」的锁定

- 状态：**暂存**（已调研，未实施）
- 日期：2026-12-04
- 相关：`apps/desktop/src/main/git.ts`、`RepoFooter`、`InitRepoDialog`

## 背景

工作区本来就是普通文件夹，所以"用 Google Drive 同步"有两种完全不同的做法，成本相差两个数量级：

| | A. 放进 Drive 文件夹 | B. 接 Drive API |
|---|---|---|
| 谁负责同步 | Google Drive 桌面版 | 应用自己 |
| 应用改动 | **0** | OAuth + 同步引擎 |
| 冲突 | Drive 生成 `xxx (conflicted copy).md` | 自己实现 |
| 离线 | 依赖 Drive 的离线标记 | 自己实现 |
| 工作量 | 0 | 1.5–2 周 |

## A. 文件夹方案（零代码）

```
~/Library/CloudStorage/GoogleDrive-<account>/My Drive/Notes/
```

Nexus 打开这个目录即可。要求：安装 Drive 桌面版，把 Notes 标记为可离线使用。

**这是当前唯一开箱即用的方案**，且最符合"文件即产品"：Drive 只是另一个会动这些文件的程序。

已知代价：

- 同步延迟（秒级到分钟级），本地看到的始终是缓存
- 冲突以"副本文件"的形式出现，需要人合并
- 文件监听看到的是本地事件，不反映远端

## B. Drive API 方案（应用自己同步）

### 需要准备的东西

| 项 | 说明 |
|---|---|
| Google Cloud 项目 | console.cloud.google.com |
| 启用 Drive API | API Library → Enable |
| OAuth 同意屏幕 | External；未发布时 Testing 模式，**最多 100 个测试用户** |
| OAuth 客户端 | 类型 **Desktop app** → client_id（public client，**不保存 secret**） |
| 重定向 | loopback `http://127.0.0.1:<随机端口>` + **PKCE S256** |
| 换 token | `https://oauth2.googleapis.com/token`，拿 refresh token |
| token 存储 | Keychain（与 LLM key 同一套做法），不进工作区 |

参考：[OAuth 2.0 for Desktop Apps](https://developers.google.cn/identity/protocols/oauth2/native-app?hl=en)

### 权限范围（关键决策）

| scope | 可见范围 | 验证成本 |
|---|---|---|
| **`drive.file`** | 仅本应用创建/打开的文件 | **非敏感，无需安全评估** |
| `drive` | 用户全部 Drive | 敏感/受限，需验证，公开分发可能需 CASA |

**选 `drive.file`**：审核成本几乎为零，代价是只能同步应用自己创建的文件——对专用笔记目录刚好合适。

参考：[Choose Google Drive API scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)

### 同步引擎

| 需求 | 做法 |
|---|---|
| 增量拉取 | `changes.getStartPageToken` → `changes.list` 循环（[文档](https://developers.google.com/workspace/drive/api/guides/manage-changes)） |
| 本地 → 远端 | 按 `appProperties` 里的相对路径建目录树并上传 |
| 远端 → 本地 | 下载到临时文件 → `atomicWrite` 替换 |
| 冲突 | 比较 mtime + 内容哈希；两边都变则写 `xxx.conflict.md` |
| 限流 | 指数退避（[配额](https://developers.google.com/workspace/drive/api/guides/quotas)） |

工作量拆解：OAuth 2–3 天，同步引擎 5–8 天，冲突与测试 3 天。

## 决策：工作区只允许一种同步渠道

### 状态存哪

```jsonc
// <workspace>/.nexus/config.json
{
  "sync": {
    "provider": "drive",        // "none" | "git" | "drive" | "icloud" | "folder"
    "chosenAt": "2026-12-04T01:00:00Z",
    "connected": true
  }
}
```

放在工作区里，跟着笔记走：换机器打开就知道这个库用哪种同步。

### 接口

```ts
type SyncProviderId = 'none' | 'git' | 'drive' | 'icloud' | 'folder'

interface SyncProvider {
  id: SyncProviderId
  /** 连接：git 选仓库/初始化；drive 走 OAuth；folder 只需选目录。 */
  connect(): Promise<void>
  /** 断开只清同步状态，文件保持原样。 */
  disconnect(): Promise<void>
  status(): Promise<{ state: 'idle' | 'syncing' | 'conflict' | 'error'; pending: number }>
  sync(): Promise<{ ok: boolean; message: string }>
}
```

现有 git 面板是第一个实现（`CliGitBackend` 那套），Drive 是第二个。

### 锁定规则

- 选定 provider 后，设置页其它选项**置灰**并显示当前选择
- 更换必须先「断开同步」，弹窗说明后果
- 断开**不删文件**，只清除同步状态与 token

**为什么只能一个**：两套系统同时写同一批文件时，冲突无法自动解决，也无法判定哪份是权威版本。这不是洁癖，是数据安全底线。

## 建议路线

| 阶段 | 内容 | 成本 |
|---|---|---|
| **P0** | 文档加一节「用 Drive / iCloud 文件夹当工作区」 | 0 |
| **P1** | `.nexus/config.json` 存 provider + 设置页选择器 + 锁定 | 半天 |
| **P2** | `DriveProvider`（`drive.file` + changes API） | 2 周 |

## 未决问题

1. **同步状态的所有权**：API 方案里，应用额外持有一份状态（page token、文件 id 映射、冲突副本）。这份状态损坏后如何恢复？Drive 桌面方案里这个问题归 Google，API 方案里归我们。
2. **多设备首次同步**：新机器连上时是"下载全部"还是"选择子目录"？
3. **与 git 的关系**：如果一个库已经在用 git，Drive 应该被禁止还是允许叠加（git 仓库放进 Drive 文件夹会同步 `.git`，通常不建议）？
4. **iCloud 是否同等待遇**：它没有 API，"文件夹"方案即可，是否需要单独列一个 provider 名称仅用于显示？
