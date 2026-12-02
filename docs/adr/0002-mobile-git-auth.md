# ADR-0002 · Git 认证与移动端

- 状态：**待办**（已讨论，未实施）
- 日期：2026-12-03
- 相关：`apps/desktop/src/main/git.ts`、`RepoFooter`、`InitRepoDialog`

## 背景

桌面端的 Git 集成直接调用系统 `git`（`execFile`），认证交给操作系统：

- HTTPS 走 `osxkeychain` / Windows Credential Manager
- SSH 走 `~/.ssh` + ssh-agent

这套方案在 macOS 上零配置、体验最好，但它**依赖一个真实的 shell 环境**，而移动端（iOS/iPadOS）没有：

| 桌面有 | iOS 有 |
|---|---|
| `git` 可执行文件 | ❌ 沙箱内不允许起子进程 |
| `~/.ssh`、ssh-agent | ❌ 没有用户可见的文件系统 |
| 系统钥匙串 + credential helper | ✅ Keychain（但需自己接线） |
| 任意目录作为工作区 | ❌ 只能访问 App 容器内的目录 |

结论：**移动端不能沿用「调系统 git」**，必须换成纯 JS 或原生的实现，认证模型也随之改变。

## 决策（建议）

### 1. 认证方式：HTTPS + Personal Access Token 为主

| 方案 | 桌面 | 移动 | 评价 |
|---|---|---|---|
| **HTTPS + PAT** | ✅ | ✅ | **推荐**。同一套代码两端通用，token 可撤销、可限权 |
| OAuth Device Flow | ✅ | ✅ | 体验更好（不用粘贴 token），需要额外一轮实现；可作为 PAT 的升级 |
| SSH key（应用内生成） | ✅ | ⚠️ | 移动端要在 JS 里实现 SSH 传输，脆弱且难调试；仅在用户坚持时做 |
| 系统 credential helper | ✅ | ❌ | 现状，桌面继续用 |

**权限范围**：PAT 用 fine-grained token，只授一个仓库的 `Contents: Read and write`。

### 2. 凭据存储：Keychain，绝不进工作区

与 Learn 插件的 API key 同一条原则：**密钥永不写入工作区**（否则会被 `git add` 提交）。

```
Keychain
└─ nexus.git.<host>            { kind: 'pat' | 'oauth', secret, username? }
```

- macOS：Keychain Services
- iOS：Keychain，`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`
- 可选：Face ID 解锁（`LocalAuthentication` 门禁）

### 3. 为移植预留的接口（现在就能做，成本极低）

把 `git.ts` 的函数收敛到一个接口后面：

```ts
export interface GitBackend {
  status(): Promise<GitStatus>
  commit(message: string, paths: string[]): Promise<GitResult>
  pull(): Promise<GitResult>
  push(): Promise<GitResult>
  init(remote: string, options: InitOptions): Promise<GitResult>
}

export class CliGitBackend implements GitBackend      // 桌面：系统 git（现状）
export class IsoGitBackend implements GitBackend      // 移动：isomorphic-git + token
```

以及凭据提供者：

```ts
export interface CredentialProvider {
  get(host: string): Promise<{ username: string; password: string } | null>
  set(host: string, credential: Credential): Promise<void>
  clear(host: string): Promise<void>
}
```

桌面的 `CliGitBackend` 用系统 helper（`get()` 恒为 null），移动端的 `IsoGitBackend` 用 Keychain 实现。

**现在引入这层抽象的成本 ≈ 1 小时**（把现有函数改成类方法），但能把"换成另一种 git 实现"变成"加一个类"。

### 4. 移动端还要面对的现实问题

- **工作区位置**：iOS 没有"打开文件夹"，仓库只能放在 App 容器内；对外通过 Files App / 分享导出
- **后台执行**：拉取/推送只能在前后台切换的窗口内完成；长任务需要 background task + 进度提示
- **性能**：`isomorphic-git` 比原生 git 慢，首次克隆大仓库（含图片）可能几十秒；建议 notes 仓库保持小，图片考虑 LFS 或外链
- **冲突**：移动端更容易出现"离线改了、远端也改了"，需要显式的冲突 UI（桌面目前也还没做）

## 现在不做的事

- 不实现移动端（先保持桌面）
- 不引入 SSH（除非明确需要）
- 不改现有提交/推送逻辑（只在外面包一层接口）

## 待办清单

- [ ] `GitBackend` 接口 + `CliGitBackend` 包装（桌面行为不变）
- [ ] `CredentialProvider` 接口 + macOS Keychain 实现
- [ ] 设置页：PAT 的添加/撤销（桌面可用，移动复用）
- [ ] 移动端：`IsoGitBackend`（isomorphic-git + Keychain）
- [ ] OAuth Device Flow（可选，替代手填 PAT）
- [ ] 冲突处理 UI（桌面与移动共用）

## 未决问题

1. 移动端是否保留"工作区 = 仓库"的模型，还是改成"每个笔记库一个仓库、存放在 App 容器内"？
2. 是否需要支持多个远端（GitHub + 自建 Gitea）？
3. PAT 过期后如何提示（`git push` 会返回 401，需要翻译成人话）？
