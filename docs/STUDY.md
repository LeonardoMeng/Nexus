# Study model and the Nexus MCP service

Nexus owns the notes and the learning state; AI tools (Claude Code, Codex, …)
do the talking. They reach Nexus through an MCP service that runs inside the
app process, so it reads and writes the same files the app does. Nexus must be
open for it to answer.

Design: "Nexus 定位与学习设计方案" (Claude Doc). This is step 1 of its roadmap:
the seven minimal tools, the Learn data imported, and states limited to
unknown / weak / solid (no FSRS yet).

## Connect a client

On first launch Nexus writes `~/.nexus/mcp.json`:

```json
{ "url": "http://127.0.0.1:47821/mcp", "token": "…" }
```

Claude Code:

```bash
claude mcp add --transport http nexus http://127.0.0.1:47821/mcp \
  --header "Authorization: Bearer $(node -p 'require(process.env.HOME + "/.nexus/mcp.json").token')"
```

The service listens on 127.0.0.1 only, needs the bearer token on every
request, and refuses requests that carry an `Origin` header (web pages).
`NL_MCP=0` turns it off, `NL_MCP_PORT` changes the port, `NL_MCP_CONFIG`
moves the config file (for test instances).

## Skills

One learning skill, `skills/nexus-learn`, for Claude Code. It talks a topic
through like a colleague and decides turn by turn how to go on: Socratic
follow-ups when an answer is vague or wrong, asking the learner to explain it
to a layperson (Feynman) once answers are steady, hints when they are stuck,
plain answers when they only asked a question. The learner never picks a
mode. It records one probe per question in the background, writes the session
back, and may offer to add a weak point to the topic's note (previewed first).

Install it for every project by linking it:

```bash
mkdir -p ~/.claude/skills && ln -sfn "$PWD/skills/nexus-learn" ~/.claude/skills/nexus-learn
```

Then just talk: "聊聊 attention", "QKV 我总记混", "今天学点什么".

## Tools

| Tool | Does |
|---|---|
| `search_notes` | Search notes and folder pages by title and text |
| `read_note` | One note by path or title, with its outgoing links |
| `write_note` | Create a note (optionally under a parent) or append to one |
| `edit_note` | Local edits (replace, insert after/before a unique anchor, append to a section); every other byte, frontmatter included, stays as it was. Previews by default; applying needs the preview's `base_hash` |
| `git_status` | Is it a repo, branch, changed files; with `diff`, what would be committed |
| `commit_notes` | Commit the named changed files with Nexus's own commit (never pushes) |
| `get_learning_context` | Topic, related notes, state per Bloom level, open misconceptions, classic questions, suggested openers |
| `start_session` | Start a conversation on a topic and mode; an unknown topic becomes a *candidate* |
| `record_probe` | One question and how it went; returns the recomputed cell |
| `end_session` | Summary and next openers; writes the session as a note under `Study Sessions/` |

Tools never call a model and never take a score: the client reports what
happened (`outcome`, `hint_level`, `misconception`), Nexus computes the state.

## Data

```
.nexus/study/topics.json                 shared: topics (attention-sized subjects)
.nexus/study/classics.json               shared: classic questions with key points
.nexus/study/users/<id>/probes.jsonl     per person, append-only evidence
.nexus/study/users/<id>/sessions.jsonl   per person, session start/end events
```

Only probes are facts. Cell states, misconceptions and openers are computed
from them (`apps/desktop/src/main/study/mastery.ts`), so rules can change
without losing history.

- **unknown**: no probe at this topic × level.
- **weak**: the latest probe was `scaffolded`, `told`, `wrong` or `tests_failed`, or a misconception found at this level is open.
- **solid**: the latest probe was `independent`, `light_hint` or `tests_passed`, and nothing is open.
- No inference across levels: a right answer at *analyze* leaves *remember* as it was.
- A misconception clears only when a later probe names it (`resolves_misconception`) and is answered `independent` or `tests_passed`.

Openers come in this order: misconceptions to verify, weak cells, what the
last session planned, then levels with no evidence (a classic question where
one fits).

## Seeding from Learn

When `.nexus/study/topics.json` does not exist, Learn's knowledge points
(`.nexus/learner/points.json`) become topics and its questions
(`.nexus/plugins/learn/questions.json`) become classic questions, with the
rubric or reference answer as key points. Old mastery, reviews and scores are
not carried over: evidence starts from zero.

## Tests

```bash
npm run test:study
```
