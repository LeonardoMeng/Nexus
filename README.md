# Nexus

**Your notes are files on disk. Nothing else owns them.**

A filesystem-first workspace for writing and learning: every page is a plain `.md` file with YAML
frontmatter, every folder is a folder, and the whole workspace can be versioned by git the moment
you want it to be.

> Notion-shaped on the surface, completely independent underneath. If this app disappears tomorrow,
> your notes still open in any editor.

![Nexus](docs/visual-regression/actual.png)

---

## What makes it different

| | |
|---|---|
| **The file is the product** | No database, no cloud, no proprietary block format. Markdown + frontmatter, readable by anything, diffable by git. |
| **Built for retention, not just storage** | The built-in Learn plugin turns notes into spaced-repetition practice — because a note you never recall is a note you never learned. |
| **Local first, git when you want** | A built-in repository panel: commit, pull, push, or initialise a repo from the sidebar. Nothing is committed automatically. |
| **Themes are data** | Every colour and size is a CSS variable. A lint step fails the build if a component hardcodes one. |
| **Plugins are isolated** | A plugin gets a narrow host API and its own storage directory; it cannot touch your notes behind your back. |

---

## Quick start

Day to day, run this anywhere:

```bash
nexus
```

The command is `nexus` — a shell function in `~/.zshrc` pointing at `bin/nexus`. It rebuilds on
launch when the source changed. Open a new terminal (or `source ~/.zshrc`) the first time.

For development:

```bash
npm install          # dependencies
npm run setup        # once: download the Electron binary (~100MB)
npm run dev          # dev mode with HMR
```

Production build and preview:

```bash
npm run build        # outputs apps/desktop/out
npm start            # run the production bundle
```

> **Containers / CI**: if Chromium's sandbox cannot start, set `NL_NO_SANDBOX=1`.
> Never set it for normal desktop use — it disables the process sandbox.

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development mode with renderer HMR |
| `npm run build` | Build main / preload / renderer |
| `npm run typecheck` | Full TypeScript check |
| `npm run lint:tokens` | Fails on hardcoded colours or font sizes (theme discipline) |
| `npm run e2e` | Real-app end-to-end suite against the filesystem |
| `npm run test:learn` | Unit checks for the Learn plugin (scheduling, storage, topics, grading) |
| `npm run capture` | Screenshot the UI at 1470×1164 into `docs/visual-regression/actual.png` |
| `npm run visual` | build → capture → pixel-diff against the reference |
| `npm run seed` | Regenerate `fixtures/notes` (the fixed library used for visual regression) |

---

## Project layout

```
apps/desktop/
  src/main/          Electron main: window, menu, filesystem, git
  src/preload/       contextBridge API exposed to the renderer
  src/renderer/      React UI (zero Node dependencies, runs in a browser)
packages/theme/      Design tokens: types, presets, JSON → CSS variables
fixtures/            Notes used by tests (fixed input for visual regression)
scripts/             Screenshots, pixel diffing, theme lint
docs/PLAN.md         Technical plan and milestones
docs/ref/            Reference screenshots
```

**Why the layering matters**: the renderer only depends on `window.api`. Swapping Electron for
Tauri, or shipping a web build, means rewriting the adapters — not the UI.

---

## Data model: the filesystem is the database

Opening any folder opens a workspace (default `~/WorkSpace/Notes`):

```
workspace/
├─ Git.md                          # one .md = one page
├─ Artificial Intelligence/        # a folder = a page with children
│  ├─ _index.md                    # the folder's own title/icon/order
│  └─ What is AI (AI).md
└─ .notion-lite/trash/             # fallback when the OS trash is unavailable
```

A page file:

```markdown
---
title: What is Artificial Intelligence (AI)
icon: 🧠
order: 3          # sibling order, float — inserting only rewrites one file
created: 2026-11-30T02:00:00+11:00
updated: 2026-11-30T02:00:00+11:00
---

Body…
```

- **Frontmatter is the title.** The filename is generated once at creation and never follows later
  title edits — that keeps renames out of your git history.
- **Ordering writes one field.** Dropping a page between two others takes the midpoint of their
  `order` values, so a reorder touches a single file.
- Scanning skips dot-directories, `node_modules` and `out`, so code can live in the same repo.
- Writes are atomic (`temp file → rename`); deletion prefers the OS trash.

---

## The editor

The body is a live TipTap (ProseMirror) instance, not rendered HTML.

| Area | Capability |
|---|---|
| Blocks | Paragraph, H1–H3, bullet/ordered/task lists, quote, callout, code block, divider, image, table |
| Block actions | Six-dot handle on hover; drag to reorder (native ProseMirror drag) |
| Inline | Bold, italic, underline, strike, inline code, link, `==highlight==` |
| Slash menu | Type `/` in an empty paragraph, filter by typing, ↑↓ to pick, Enter to insert. **Page** creates a sub-page and inserts a clickable link |
| Floating toolbar | Appears on selection: `B I U S </> 🔗` |
| Markdown shortcuts | `# `, `- `, `1. `, `> `, ```` ``` ```` convert as you type |
| Title | Click the big title to edit; written back to frontmatter on blur |
| Saving | 600ms after you stop typing; flushed immediately on page change or blur |

**Markdown is generated by walking the ProseMirror tree** (`editor/markdown.ts`) instead of going
through HTML→turndown, so bold, ordered-list start numbers and quotes survive the round trip. The
read direction parses Markdown with `marked` into HTML and hands it to the editor (task-list items
get a small DOM normalisation first).

Round-trip is asserted: the e2e suite edits *What is AI* and reads the file back, checking heading
levels, lists, bold, quotes and links.

---

## Tabs

Browser-like, as Notion does it:

| Action | Result |
|---|---|
| Click a page in the sidebar | Navigates in the **current tab** (tabs don't pile up) |
| `⌘T` or the `+` in the tab strip | Creates a page and opens it in a **new tab** |
| `⌘W` | Closes the current tab |
| Click a tab | Switches to that page |
| Closing the active tab | Moves to the neighbouring tab |
| Closing everything | Empty state; opening from the sidebar creates a tab again |

Tabs are attached to pages by `relPath`, and the page tree remains the single source of truth for
titles and icons (`findPage`), so renames, external edits and deletions are reflected automatically.
Open tabs persist in localStorage and are restored on launch (missing pages are dropped).

---

## Navigation and the sidebar tree

Three entries at the top of the sidebar: `Home` / `Chat` / `Calendar`.

- Only the **selected** entry expands to "icon + name"; the rest stay icon-only
- The page tree lives under Home; under Chat are placeholders for chats and agents
- Below its children, a page also lists **its own H1–H3 headings**
  - sub-pages: document icon, normal text colour
  - headings: `H1/H2/H3` icon, muted colour, indented by level (7px per level — half the sub-page step)
  - **a sub-page written as a heading**: `/page` inserts `## 📄 [Title](path)`. It reads as a heading
    in the body (same size and colour as its siblings, plus an underline), and the level comes from
    the `##`. The sidebar indents it the same way and shows a fused "page + H2" icon
  - levels can be toggled individually under `⋯ → Appearance & layout → Outline levels`; a sub-page
    whose level is hidden floats up to the nearest visible heading instead of disappearing
- Expanded pages show their headings too — not only the active page — so opening a child does not
  collapse the parent's outline. Non-active pages are parsed from disk; the active page uses the
  live editor structure
- **Internal links**: links inserted by `/page` are clickable. Paths containing spaces are written
  as `(<path>)` because CommonMark requires it
- **Renaming a page rewrites every link to it** (`renamePage` → `rewriteLinks`); auto-generated link
  text (`📄 Old title`) follows, custom link text is left alone
- A sub-page link is an **atomic node**: you cannot half-edit it into a broken link. Single click
  opens the page, double click renames it in place, and the rename moves the file and rewrites every
  reference in one step

---

## Outline column (TOC)

Every H1–H3 in the page is collected into a plain-text column docked to the left of the body:

- No borders, no background, long titles wrap
- The section you are reading is highlighted, updated on scroll (30% from the top of the viewport)
- Clicking an entry scrolls to that heading, indented 0 / 16 / 32px by level
- It is an **overlay**: toggling it never reflows the note column
- **Closed by default**; toggle from `⋯ → Appearance & layout` (a second-level panel that slides
  left, so the menu itself does not jump), remembered in localStorage
- The outline comes from the editor's document tree, not from regex over Markdown, so it is always
  in sync
- **Clicking a sub-page row twice** opens it: the first click scrolls to the heading, the second
  follows the link

---

## Sub-pages

Any page can have children: hover a row and click `+`, or press `⌘⇧N` inside the page.

One rule is unavoidable — **only a folder can hold children**. The first time you add a sub-page to
an ordinary page, `X.md` becomes the folder page `X/_index.md` and the child lands in `X/`.

> Cost: relative links from outside to `X.md` break. That is the price of "folder means hierarchy";
> in exchange you get one file per page, no index files, and clean diffs.

---

## Images

Paste with `⌘V` (or drag an image in) and it is:

1. Named by content sha1 and written to `images/` at the workspace root — pasting twice stores it once;
2. Inserted as `![](images/2f09df….png)` — a **relative path**, so it survives moving machines and git;
3. Served through a custom `nlfile://` protocol, so it renders in development (http) and production
   (file) alike, while the file keeps a relative path.

**Remote images are localised**: when pasted rich text contains `<img src="https://…">`, the editor
downloads it into `images/` in the background (25MB limit, 20s timeout, `image/*` only) and swaps the
node for a relative path. The original URL shows meanwhile, so nothing blanks out. Inline `data:`
images are stored the same way.

> Known limitation: `![](https://…)` already written into old notes is localised when that page is
> opened and edited — there is no library-wide sweep.

---

## Persistence and safety nets

Without git in the loop, the app has to be the safety net:

| Mechanism | Behaviour |
|---|---|
| **Atomic writes** | Temp file → `rename`; a power cut cannot leave half a file |
| **Autosave** | 600ms after the last keystroke; immediate flush on page change, window blur or hide |
| **External changes** | `fs.watch` recursively; edits from vim, `git pull` or Finder refresh the tree and body |
| **Not fooled by itself** | The app's own writes are recognised by **content hash** — not a time window, which would swallow real edits landing right after a save |
| **Conflict guard** | An external change while you have unsaved input raises a banner; it never overwrites silently |
| **Version history** | Each overwrite snapshots the old content into `userData/history` (merged within 2 minutes, max 200 per page); `⋯ → Version history` previews and restores |
| **Crash draft** | Every keystroke writes a draft to localStorage; reopening a page whose draft differs from disk offers **Restore / Discard** |

History lives in `userData`, not in the notes folder, so it never pollutes the workspace — and once
git is in place, it will not commit that history either.

---

## Text style presets

Select text and press a shortcut to apply a set of inline styles (weight + text colour + background):

| Shortcut | Preset | Result |
|---|---|---|
| `⌘⇧1` | Emphasis | red `#E03E3E` on `#FBF3DB`, bold |
| `⌘⇧2` | Note | blue `#337EA9` on `#DDEBF1` |
| `⌘⇧3` | Done | green `#448361` on `#DBEDDB` |
| `⌘⇧4` | Muted | grey `#787774` |

- Pressing the same shortcut again removes it (while the selection is intact)
- The floating toolbar appears after a ~0.4s pause, so dragging a selection does not get interrupted;
  its right edge carries four swatches
- The slash menu can **insert** a preset (`/mark`, `/note`, …) with the text already selected
- Every preset is a command, so it shows up in `⌘,` and can be rebound
- Stored as inline HTML: `**<span style="color: #E03E3E; background-color: #FBF3DB">text</span>**` —
  readable by any Markdown tool, no app required
- Parsed back by a custom mark, so the round trip is lossless

---

## Annotations (解析)

Press `⌘⇧M` on any block (or use `/annotation`) to attach an explanation to it.

- Collapsed to one line by default: `▸ Annotation  first 40 characters…`; expands on click or focus
- An annotation is **content**, stored in the note:

```markdown
The premise here is load testing. <!-- ^a1b2c3 -->

<!-- @a1b2c3 -->
> [!NOTE] Annotation
> Load testing is not about finding bugs; it exposes capacity limits.
```

- `<!-- ^id -->` is a block id (generated on demand, never shown in the UI); `<!-- @id -->` says
  which block the annotation is anchored to
- Open it in GitHub or Obsidian and it degrades to an ordinary quote — **the text is portable, only
  the anchor is lost**
- Collapsed state is view-only, never written to the file
- Copying a block gives the copy a new id, and annotations in the same selection follow the copy
- If the anchored block is deleted the annotation becomes orphaned: the panel flags it, and you can
  re-anchor it to the block above or delete it

Design and trade-offs: [docs/adr/0001-annotations.md](docs/adr/0001-annotations.md).

---

## Formulas

Inline `$E=mc^2$`, block `$$…$$`, rendered with KaTeX.

- Typing `$…$` converts as you go (**the content may not contain spaces**); for anything with spaces,
  select it and press `∑` in the toolbar
- `/math` inserts a block formula
- Click a formula to edit its source; Enter saves, Esc cancels. Syntax errors show the source and the
  message instead of crashing
- Stored as standard Markdown math, so any KaTeX/MathJax tool renders it
- **Single-line `$$…$$` is accepted too** (the form copied out of papers and chat logs)
- `\\text{…}` pasted from JSON or chat is repaired to `\text{…}` on paste; existing notes can be fixed
  in bulk with `node scripts/fix-math-escapes.mjs <workspace> [--write]` (dry-run by default)

**Why inline math forbids spaces**: `$5 and $10` is far too common in prose. The rules follow
Pandoc's `tex_math_dollars`:

| Rule | Effect |
|---|---|
| No space after the opening `$` | `$ x$` does not count |
| No space before the closing `$` | `$x $` does not count |
| No digit right after the closing `$` | `$5` and `$10` never pair up |
| No line breaks | One stray `$` cannot swallow the next paragraph |
| `\$` escapes | For a literal dollar sign |

Live conversion adds one more: **no spaces inside**. At typing time the app cannot see what follows,
so it cannot know whether the closing `$` is followed by a digit — the stricter rule covers `$5 and $`.

---

## Plugins

Plugins are optional modes, peers of Home and Chat:

- A plugin adds an entry to the sidebar; opening it **turns the sidebar into the plugin's own menu**
  and renders its pages in the main area
- A plugin can only act through `PluginHostApi`: read the workspace, read/write its own storage,
  notify
- Storage lives in **`<workspace>/.nexus/plugins/<id>/`**, so a commit carries it with the notes
  (the location can be overridden with `NL_PLUGIN_ROOT` for tests)
- The registry is `renderer/src/plugins/registry.tsx`; the shell never writes `if (id === …)`

The first plugin — **Learn** — is specified in [docs/PLUGIN-LEARN.md](docs/PLUGIN-LEARN.md):

> Markdown, mind maps and canvases are ways to *present* knowledge; none of them guarantees it was
> absorbed. Learn closes that loop: import a JSON outline of topics and knowledge points, practise
> them in exam-style sessions, and let spaced repetition decide what comes back.

- **Topics** and **Knowledge points** as sortable tables, with JSON import (prompt included)
- **Practice** grades the whole paper after you submit — no feedback mid-session
- **Question bank** and **mistake book**, where the book is the bank filtered to questions you marked
  or missed
- **Dashboard** scoped by a collapsible topic tree (H1–H4), showing due count, mastery, streak and
  average score
- Scheduling lives in one file (`scoring.ts`): two pure functions and a table of named constants

---

## Three-column layout

Page tree / document / panel, with **draggable dividers**:

- Both handles are `role="separator"` with ← → keyboard nudging (±16px) and double-click to reset
- Widths persist in `localStorage['nl:layout']`; left 200–380px, right 280–560px
- The right rail toggles with `⌘⇧R`, `View → Show/hide right panel`, or `⋯ → Appearance & layout`
- The rail is driven by a **panel registry**: adding an entry to `panels/registry.tsx` adds a tab
- The first panel is **Annotations**: every annotation on the page, click to highlight the block

---

## Interface language

English / 中文, **English by default**. Two ways to switch:

- `⋯ → Appearance & layout → Language`
- Native menu `View → Language`

The native menu, the document's `lang` attribute and every visible string update together; the choice
is stored in localStorage. Details in [docs/I18N.md](docs/I18N.md): dictionaries live in `shared/i18n/`,
shared by main and renderer, and `zh.ts` uses `satisfies Record<MessageKey, string>` so a missing key
fails the build. Note content is never translated.

---

## Type scale presets

Three body sizes, under `⋯ → Appearance & layout → Size`, applied immediately and remembered:

| Preset | Body | H1 / H2 / H3 |
|---|---|---|
| Small | 14px | 36 / 23 / 20 |
| **Default** | **16px** | **40 / 26 / 22** |
| Large | 18px | 44 / 29 / 25 |

The first version matched the reference screenshot 1:1 — which happens to be Notion's *small text*
mode. It is small for daily use, so the default moved to 16px. Visual regression forces small text
back with `NL_SMALL_TEXT=1`, keeping the comparison meaningful.

---

## Motion

| Where | Effect |
|---|---|
| Sidebar collapse (`⌘\`) | 240px ↔ 0 width transition (220ms); content stays 240px wide, so it clips instead of reflowing |
| Top-left area | Narrows to 138px in step (traffic lights + sidebar button) |
| Home / Chat / Calendar | Panel fades in with a 6px shift; the label slides a further 3px |
| Tab selection | Background/border transition, 160ms |

Everything respects `prefers-reduced-motion: reduce`.

---

## Theming (no hardcoded styles)

Three layers, later wins:

```
built-in preset packages/theme/src/presets/notion-light.ts
  ↓
workspace .notion-lite/theme.json     (M4, travels with the notes)
  ↓
live edits in the settings panel      (M4)
  ↓
:root { --nb-* }  →  components only read variables
```

Components contain only references like `var(--nb-color-text)` and `var(--nb-font-size)`.
`npm run lint:tokens` rejects any hardcoded hex colour, `font-size: 13px`, or content width.

Changing the theme means changing one JSON file. The default preset's numbers were measured off the
reference screenshot:

| Item | Value |
|---|---|
| Sidebar / content column | 240px / 708px |
| Body | 14px, line-height 1.5 |
| H1 / H2 / H3 | 36 / 23 / 20px |
| Primary / secondary text | `#2C2C2C` / `#979895` |
| Sidebar / main background | `#FAF8F6` / `#FFFFFF` |

---

## Visual regression

```bash
npm run visual
```

Playwright screenshots the app at 1470×1164 (the reference size) and compares it pixel by pixel with
`docs/ref/notion-reference.webp`, writing `actual.png`, `diff.png` and `compare.png` (reference /
actual / difference) into `docs/visual-regression/`.

| Metric | Value |
|---|---|
| Raw similarity | ~91.3% |
| **Aligned similarity** | **92.65%** (content sits 18px above the reference) |

> The content column was widened from 620px to 708px and the body grown to 16px, so the pixel score
> necessarily dropped: it now measures closeness to the original Notion screenshot, not quality.
> Feature correctness is guarded by 201 e2e assertions instead.

The gap is dominated by glyph rasterisation — the reference was rendered at 1.57× DPR and scaled, so
sub-pixel glyph positions cannot match exactly. Structurally the layout is aligned: the 29 body
blocks sit within 3.6px of the reference on average, and the first nine are within 1px. The number is
a **regression guard**: any change that drops it changed the visuals.

`npm run e2e` currently runs **201 assertions**, covering workspace CRUD, filenames following titles,
sub-pages and hierarchy, drag ordering, search, editor write-back, the slash menu, block dragging,
callout round-trip, external change sync, version rollback, draft recovery, the outline column,
keybinding rebinding, multi-tab behaviour, clipboard images, remote image localisation (against a
local HTTP server), language switching (including the native menu), page blocks and internal links,
link rewriting after rename, three-column dragging and persistence, annotations and block ids, the
panel registry, orphan repair, inline/block formulas, the plugin shell, the Learn plugin's tables and
exam flow, commit/push, and repository initialisation.

---

## Milestones

- [x] **M0** Skeleton, theme pipeline, visual regression
- [x] **M1** Workspace and sidebar: real directories, page CRUD, drag and drop, ⌘K search
- [x] **M2** Block editor: TipTap schema, slash menu, floating toolbar, Markdown round trip
- [x] **M2.5** Block handles, tables, callouts (GitHub alert syntax), highlight
- [x] **M3** Persistence: frontmatter, atomic writes, external change watching, local history, crash drafts
- [x] **M5** Polish: tabs, keybindings, native menu, outline, sub-page hierarchy
- [x] **M7** Git panel: status, commit, pull, push, initialise, remote
- [x] **M8** Plugins: shell, host API, the Learn plugin
- [ ] **M2.6** Toggle blocks, images stored under `assets/`
- [ ] **M4** Theme editor panel, light/dark, import/export
- [ ] **M6** Package a dmg

See [docs/PLAN.md](docs/PLAN.md) for the details.
