---
name: task
description: Solo-friendly TDD task workflow. Triages any feature, bugfix, or refactor into Level 1 (auto-implement), Level 2 (clarify options first), or Level 3 (high-impact/refactor plan approval), enforces tests, and hands off to /ship-revision when done.
---

# Solo Task Workflow (`/task`)

A lightweight, solo-project equivalent of `/ticket` — used for distinct features, bugfixes, or refactors with clear guidelines, run in a **fresh context window** per task.

## 0. Cold-Start Orientation
Assume a brand-new context window with no prior conversation history:
1. Check `git status --short` to see if the working tree is clean.
2. Inspect the relevant source files directly (and respect `AGENTS.md` boundaries) before triaging.

## 1. Triage (Scope & Classify)
Before editing code, inspect the relevant files and classify the task into one of three levels:

- **Level 1 — Straightforward (Auto-proceed):**
  - Clear requirements, single sensible approach, low risk, and no destructive or compliance-sensitive changes.
  - **Action:** Proceed directly to **Step 2 (TDD Build)** without stopping to ask. State any minor defaults you chose in the final summary.
- **Level 2 — Minor Change with Open Questions (Stop at Gate A):**
  - Scoped change, but there are 2+ viable approaches or open-ended UX/design decisions the user should pick.
  - **Action:** Stop and present the options with trade-offs (concise, plain English). Wait for the user's reply before writing code.
- **Level 3 — Refactor or High-Impact Change (Always Stop at Gate A):**
  - Cross-cutting refactors, schema/IPC breaking changes, new subsystems, or anything touching Riot/Overwolf compliance surfaces (`AGENTS.md` Section 1).
  - **Action:** Write a concise plan (files affected, test strategy, risks) and save it to `.tasks/<slug>.md` if the task may span multiple sessions. Wait for explicit approval before implementing.

> **Solo Resume Rule:** For Level 2/3 tasks that pause or span sessions, optionally track status (`scoped` → `building` → `verified` → `shipped`) and decisions in `.tasks/<slug>.md` (gitignored or local). Skip creating a file for Level 1 tasks.

## 2. TDD Build (Tests First / Verified)
Every task—regardless of level—must include automated verification:
1. **Write or update tests first** (Red → Green → Refactor):
   - **Rust core & bindings (`rust/mayhem-core`, `rust/mayhem-wasm`):** Add unit tests in `engine.rs` (or `mayhem-wasm/src/lib.rs` for DTO wiring) covering the new behavior and edge cases.
   - **Web / TypeScript / scripts:** Add or run targeted verification scripts/checks where applicable.
2. **Implement the minimal clean change** respecting `AGENTS.md` architecture boundaries across both **Web (`web/` + `rust/mayhem-wasm`)** and **Desktop/Overlay (`app/` + `rust/mayhem-napi`)** sharing `rust/mayhem-core`.
3. **Run verification:**
   ```powershell
   cargo test --manifest-path rust/Cargo.toml
   cargo clippy --manifest-path rust/Cargo.toml --all-targets -- -D warnings
   npm run build:web
   npm run build:ts
   ```
   *(If Rust or `mayhem-napi` code changed and Electron isn't locking the `.node` file, also run `npm run build:native`.)*

If a premise breaks mid-build (e.g., a Level 1 task turns out to require a Level 3 refactor), **stop** and surface the finding instead of silently expanding scope.

## 3. Handoff (Final Stop)
Never commit or push automatically — approving a plan is not permission to push.
Once tests and builds pass, present a concise summary:
- **Level & what changed** (with clickable file links)
- **Tests added / verification results**
- **One-line next step:** e.g. *"Ready to review — run `/ship-revision` when you want to commit and push."*
