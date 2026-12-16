# NextC — your next move in development

NextC is a desktop agentic coding environment. It works inside your real project folder: it reads and searches code, edits files, runs commands, checks its own work, and shows you every step. Anything risky waits for your approval, and every file change is checkpointed so it can be reviewed, rejected or restored.

> **Status: 0.2.0.** New Codex/Cursor-inspired interface, the NextC hexagon logo everywhere, and installers for Windows and macOS (see [docs/INSTALL.md](docs/INSTALL.md)).
>
> **Core status:** The agent engine, tools, security layer and all nine screens are real and tested (see [Verification](#verification)). Things that are *not* built are listed under [Not available / limitations](#not-available--limitations), and the UI labels them rather than pretending.

## License

NextC is licensed under the Apache License 2.0.
See [LICENSE](LICENSE) for details.

## Quick start

1. Install NextC (Windows: `NextC-Setup-0.2.0-<arch>.exe`; macOS: open the `.dmg`, drag to Applications — see [docs/INSTALL.md](docs/INSTALL.md) for the SmartScreen/Gatekeeper first-launch steps), or `npm install && npm start` from source (Node 22+).
2. **Settings → Providers**: enable a provider, paste an API key (or point at a local Ollama / OpenAI-compatible server), press *Test connection*.
3. Pick a model in the composer, open a project folder, and ask for something.

Without a model provider NextC cannot do anything: there is deliberately no fake or canned assistant.

## What it does

| Area | What is implemented |
|---|---|
| **Agent loop** | Streaming model responses → tool calls → results → repeat. Cancel at any point (child processes are killed). Doom-loop guard, step limit, context trimming. |
| **Tools** | `read_file`, `list_dir`, `glob`, `grep`, `write_file`, `edit_file` (exact match, CRLF-safe), `move_path`, `delete_path`, `run_command` (foreground/background), `process_output`, `process_stop`, `update_tasks`, `memory_read`, `memory_append`, `post_note`, `ask_user`, `submit_plan`. |
| **Modes** | **Ask** (read-only) · **Agent** · **Plan** (investigate, then a plan you approve) · **Flow** (see below). |
| **Flow Mode** | Planner decomposes a goal into dependency-ordered tasks (cycle-checked). You approve the plan; tasks run in order; each task's verification command is re-run *independently* of the agent; failures are fed back for a bounded number of fix attempts, then Flow pauses for you. Pause / resume / cancel, per-task approval checkpoints, survives restarts as "interrupted". |
| **ChangeLens** | Net before/after diffs per file (side-by-side or unified), the agent's stated reason for each change, files that import the changed file (from the real import graph), accept/reject per file or all, restore a whole run. An on-demand AI analysis adds what/why/risks/regressions and inline annotations, clearly labelled as model-generated. |
| **ContextMap** | Import graph for JS/TS/Python/Rust/CSS/HTML, tsconfig path aliases, exports and top-level functions, layer classification, and frontend↔backend links by matching `fetch`/`axios` URLs to Express/Fastify/Next/Flask routes and `ipcRenderer`↔`ipcMain` channels. |
| **Replay** | Per-run timeline of commands, files read, files modified, decisions (approvals, notes, plans), errors and tests/builds, with checkpoint restore. |
| **Project Health** | Unresolved imports, missing and (heuristically) unused dependencies, hard-coded secrets (values never shown), tracked `.env`, risky patterns, duplicated code, oversized files/assets. Optionally runs your type-check and build and parses `tsc` errors. |
| **Multi-agent** | Architect, Developer, Debugger, Reviewer, Tester with different tool sets (Architect/Reviewer are read-only; Tester can only write test files). They run concurrently in their own sessions, see each other's activity and a shared team board, and **file leases + stale-write checks** prevent conflicting edits. Per-role model and instructions. |
| **Project Memory** | `.nextc/memory.md` in the project: auto-detected facts (frameworks, scripts, conventions, structure) between markers, plus notes the agent appends. Plain Markdown, editable, transparent. |
| **Git** | Branch, ahead/behind, status, staged/unstaged diffs, stage/unstage, commit, branch switch/create. |
| **Providers** | Anthropic, OpenAI, Google Gemini, any OpenAI-compatible server, Ollama. Models are listed from the provider's API; keys are encrypted. |
| **Composer** | Streaming, Markdown, highlighted code with copy, `@file` references, `/` commands (modes, new thread, jump to any screen), image/text attachments, message edit & rerun, regenerate, stop, context indicator, saved tasks, branch switcher, remappable shortcuts. |
| **Interface** | Codex-style threads grouped by project, "Let's build" start screen, rounded composer with an Ask/Agent/Plan/Flow mode pill and model picker; Cursor-style title-bar search (go to file) and status bar (branch, changes, items to review, running agents, trust, model). |

## Security model

* **Workspace-scoped filesystem.** Every path is resolved and checked, including symlinks that point outside the folder.
* **Approvals.** File edits and non-read-only commands ask first (with a diff or the exact command). Options: once / this session / always for this command prefix. Commands containing pipes, redirects or chaining can never be allow-listed. Deleting always asks.
* **Command classes.** Catastrophic commands (`rm -rf /`, disk formatting, fork bombs) are blocked outright; dangerous ones (`sudo`, recursive delete, force push, hard reset, pipe-to-shell) always ask and cannot be "always allowed". Only an exact allowlist of read-only commands (`git status/diff/log`, `ls`, version checks) may run without a prompt, and that can be turned off.
* **Protected files.** `.env*`, private keys, credentials: unreadable by the agent (only variable *names* are shared). `.git` internals are never writable; `.nextc/` always asks.
* **Secrets.** API keys use OS-level encryption (Electron `safeStorage`; falls back to a local key file where no keychain exists, and says so). Output is redacted with pattern matching before it reaches the model, history or UI. Secret-looking environment variables are stripped from child processes by default.
* **Untrusted repositories.** Instruction files in a repo (`AGENTS.md`, `NEXTC.md`, `.nextc/instructions.md`) are ignored until you trust the workspace. Tool results are framed as data in the system prompt.
* **Renderer isolation.** Sandboxed, context-isolated, no Node access, CSP forbids network requests. All privileged work happens in the main process behind a typed IPC surface.
* **Recovery.** Copy-on-first-write checkpoints before any modification; stale-write detection if a file changed since the agent read it.

## Architecture

Electron + React + TypeScript. Electron was chosen over Tauri because the agent engine, tool execution and provider streaming are most reliable and testable in one Node/TypeScript process, and a Windows build can be produced from any OS (no native modules, no Rust toolchain).

```
src/shared     types + IPC contract (used by main, preload, renderer)
src/main
  providers/   anthropic · openai-like (OpenAI, compatible, Ollama) · gemini · SSE + retry
  agent/       engine (tool loop) · service (sessions, plan/approve/edit/regenerate)
               flow · checkpoints · locks · prompt · roles · context budget · explain
  tools/       fs · shell · processes · meta · registry (mode/role tool selection)
  security/    guard (paths, protection) · commands · redact · approvals
  project/     graph (ContextMap) · health · git · memory · profile · files
  store/       settings (+secrets) · workspaces · sessions · replay events
src/preload    typed bridge (contextBridge)
src/renderer   store (zustand) · components · views · design system (styles.css)
tests          engine, security, provider adapters against a scripted local server
scripts        build, tests, icons, installers (NSIS, Linux DMG), headless end-to-end drivers
build          logo.svg (the universal logo), generated icons, NSIS installer script
docs           INSTALL.md
```

## Verification

**Installers (built on Linux; see docs/INSTALL.md):** Windows executables were checked with a PE parser (correct x64/ARM64 machine type, NextC icon, version info and manifest resources intact) and the NSIS installers compile cleanly; the macOS apps are ad-hoc signed with `rcodesign` and the DMGs were opened with 7-Zip to confirm the contents, executable permissions, framework symlinks and the Applications shortcut. **None of the installers has been run on a real Windows or macOS machine.**

* `npm test` — 37 automated checks: the real tool loop streaming from a scripted local server over the OpenAI-compatible, Anthropic and Gemini wire formats; edits (CRLF preserved), approvals and denials, cancellation killing a real process, role limits, file leases between concurrent agents, stale-write protection, secret redaction, command classification, path/symlink escapes, checkpoint reject.
* `scripts/demo.cjs`, `scripts/demo2.cjs` — drive the **built Electron app** under a virtual display through every screen and 8 behaviours (Ask is read-only, Plan then approve, Flow with independent verification, reject restores bytes, git commit, Stop kills the process, …). The model in those runs is the scripted server from `tests/mock.ts`; everything else is the real code path.

**Not verified:** behaviour against live Anthropic / OpenAI / Gemini / Ollama endpoints (the adapters are tested against faithful local fakes of their streaming formats, not the real services), and the Windows build has been assembled but not executed on Windows. Use a capable tool-calling model; small local models are often unreliable as agents.

## Not available / limitations

* **MCP** is not implemented (Settings says so). Built-in tools only.
* The terminal runs one command at a time **without a TTY** (no interactive programs).
* Approval cannot see inside scripts: approving `npm test` approves whatever that script does.
* Redaction is pattern-based and cannot catch every secret. Health checks marked *heuristic* can produce false positives.
* ContextMap links imports only for the languages listed above; others are counted but not connected.
* Installers are **not code-signed** (Windows SmartScreen / macOS Gatekeeper warn on first launch; the macOS app is ad-hoc signed, not notarized). No auto-update. The Linux-built DMG is an ISO-based image without a custom Finder window layout; for a standard DMG build on a Mac (`npm run dist:mac`) or use the included GitHub Actions workflow.
* Context management trims old tool output and drops the oldest turns; there is no model-written summary compaction yet.
* Dark theme only.

## Build

```
npm install
npm run typecheck
npm test
npm start                 # build + run
npm run icons             # regenerate icons from build/logo.svg
npm run dist:win          # Windows installers (electron-builder; run on Windows)
npm run dist:mac          # macOS DMG + zip (run on a Mac)
# any host: see docs/INSTALL.md ("Building the installers yourself")
```

Data lives in the app's user-data folder (`%APPDATA%\NextC` on Windows). Per-project files live in `<project>/.nextc/` (kept out of git through `.git/info/exclude`).
