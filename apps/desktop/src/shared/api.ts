import type { AgentBudget, ChatReply, ChatRequest, Conversation, ConversationSummary } from './agent'
import type { DocStructure, HeadingItem, PageFrontmatter, PageNode } from '@nl/core'
import type { Keymap } from './commands'
import type { Locale } from './i18n'

export type { PageFrontmatter, PageNode }

export interface PageDocument {
  relPath: string
  title: string
  frontmatter: PageFrontmatter
  markdown: string
  mtime: number
}

export interface WorkspaceInfo {
  root: string
  name: string
  pages: PageNode[]
}

export interface SearchHit {
  relPath: string
  title: string
  icon?: string
  snippet: string
  score: number
}

export interface HistoryEntry {
  id: string
  ts: number
  bytes: number
}

export interface AppFlags {
  /** Visual-regression runs hide the outline column to match the reference. */
  tocClosed: boolean
  /** Visual-regression runs pin the reference (small-text) typography. */
  smallText: boolean
  /** Visual-regression runs keep the right rail closed. */
  railClosed: boolean
  /** Visual-regression runs pin the UI language. */
  locale: 'en' | 'zh' | null
}

export interface Bootstrap {
  workspace: { root: string; name: string } | null
  pages: PageNode[]
  startPage: string | null
}

/** Everything the renderer is allowed to do. The seam that keeps it portable. */
export interface DesktopApi {
  platform: string
  flags: AppFlags
  versions: { electron: string; chrome: string; node: string }
  workspace: {
    bootstrap(): Promise<Bootstrap>
    open(path?: string | null): Promise<WorkspaceInfo | null>
    /** Fires when files change outside the app (vim, git pull, Finder). */
    onChanged(callback: (paths: string[]) => void): () => void
  }
  pages: {
    scan(): Promise<PageNode[]>
    read(relPath: string): Promise<PageDocument>
    outline(relPath: string): Promise<HeadingItem[]>
    structure(relPath: string): Promise<DocStructure>
    save(relPath: string, document: { frontmatter: PageFrontmatter; markdown: string }): Promise<{ mtime: number }>
    create(parentRelPath: string | null, title: string): Promise<PageNode>
    createChild(parentRelPath: string, title: string): Promise<{ node: PageNode; parentRelPath: string }>
    createFolder(parentRelPath: string | null, title: string): Promise<PageNode>
    rename(relPath: string, title: string): Promise<{ relPath: string }>
    trash(relPath: string): Promise<void>
    move(relPath: string, newParentRelPath: string | null, index: number): Promise<void>
  }
  assets: {
    /** Persist a pasted image under `<workspace>/images/` and return its relative path. */
    saveImage(data: ArrayBuffer, mime: string): Promise<{ relPath: string }>
    /** Download a remote image (or inline data url) into `images/`. */
    importImage(url: string): Promise<{ relPath: string }>
  }
  history: {
    list(relPath: string): Promise<HistoryEntry[]>
    read(relPath: string, id: string): Promise<string>
    restore(relPath: string, id: string): Promise<void>
  }
  git: {
    status(): Promise<{
      isRepo: boolean
      root: string
      branch: string
      ahead: number
      behind: number
      upstream: string | null
      changes: { status: string; path: string }[]
      lastCommit: string | null
      nested?: string
    }>
    commit(message: string, paths: string[]): Promise<{ ok: boolean; message: string }>
    pull(): Promise<{ ok: boolean; message: string }>
    push(): Promise<{ ok: boolean; message: string }>
    init(
      remote: string,
      options: { initialCommit: boolean; push: boolean },
    ): Promise<{ ok: boolean; message: string }>
    setRemote(url: string): Promise<{ ok: boolean; message: string }>
  }
  /**
   * Model settings, in two independent sets: `agent` (the harness: Chat and
   * every agent) and `learn` (the Learn plugin's grading).
   */
  llm: {
    config(scope: 'agent' | 'learn'): Promise<{
      provider: 'deepseek' | 'openai' | 'anthropic' | 'google'
      model: string
      hasKey: boolean
      budget: AgentBudget
      path: string
    }>
    save(
      scope: 'agent' | 'learn',
      patch: {
      provider?: 'deepseek' | 'openai' | 'anthropic' | 'google'
      model?: string
      apiKey?: string
      budget?: Partial<AgentBudget>
    },
    ): Promise<{ provider: string; model: string; hasKey: boolean; budget: AgentBudget }>
    grade(request: {
      prompt: string
      reference: string
      answer: string
      rubric?: { id: string; text: string }[]
    }): Promise<{
      score: number | null
      feedback: string
      revisedReference: string | null
      grader: 'ai' | 'local'
      /** Verdicts per rubric item; the score is then computed by the caller. */
      items?: { id: string; verdict: string; quote?: string }[]
      error?: string
    }>
    /**
     * One agent step: history in, one assistant turn (text and/or tool calls)
     * out. Uses the harness's model unless `scope` is `learn` (Learn's own).
     */
    chat(request: ChatRequest, scope?: 'agent' | 'learn'): Promise<ChatReply>
  }
  /** Conversations, kept on this machine (`~/.nexus/chats/`) per workspace. */
  chats: {
    list(): Promise<ConversationSummary[]>
    read(id: string): Promise<Conversation | null>
    save(chat: Conversation): Promise<void>
    remove(id: string): Promise<void>
  }
  /** Per-plugin storage under `<workspace>/.nexus/plugins/<id>/`. */
  plugins: {
    list(pluginId: string): Promise<string[]>
    read(pluginId: string, file: string): Promise<string | null>
    write(pluginId: string, file: string, contents: string): Promise<void>
    /** Entries of a sub-directory (`users`), files and folders alike. */
    listDir(pluginId: string, dir: string): Promise<string[]>
    remove(pluginId: string, file: string): Promise<void>
    /** Whether a sub-directory is kept out of git by its own `.gitignore`. */
    ignored(pluginId: string, dir: string): Promise<boolean>
    setIgnored(pluginId: string, dir: string, ignored: boolean): Promise<void>
  }
  /** The person on this machine; stored in `~/.nexus/user.json`, never in a workspace. */
  user: {
    get(): Promise<{ id: string; name: string }>
    rename(name: string): Promise<{ id: string; name: string }>
  }
  search(query: string): Promise<SearchHit[]>
  app: {
    rememberPage(relPath: string | null): Promise<void>
    /** Keep the menu's accelerator labels in sync with the user's keymap. */
    setKeymap(keymap: Keymap): Promise<void>
    setLocale(locale: Locale): Promise<void>
    onLocale(callback: (locale: Locale) => void): () => void
    onFullscreen(callback: (fullscreen: boolean) => void): () => void
    onCommand(callback: (id: string) => void): () => void
  }
}
