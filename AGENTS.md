# AGENTS.md — Mayhem Aide

High-level engineering rules, Riot/Vanguard compliance guardrails, architecture boundaries, and MVP/PRD specification for **Mayhem Aide** (an ARAM: Mayhem overlay built on `@overwolf/ow-electron` + Rust via `napi-rs`).

> **Note:** Treat this document as the source of truth for any contributor or AI coding agent working in this repository. Do not violate Section 1 or Section 2 under any circumstances.

---

## 1. Anti-Ban & Riot Games Compliance Rules (NON-NEGOTIABLE)

Preventing account bans and staying 100% compliant with Riot Vanguard and Riot's Third-Party Application Policies is the highest priority of this project.

### Strictly Forbidden
- **NO Memory Reading or Process Injection:** Never read, scan, or write League of Legends process memory (`League of Legends.exe`, `LeagueClientUx.exe`), and never write custom DirectX/DXGI/OpenGL hooks or DLL injectors. All overlay rendering MUST go through `@overwolf/ow-electron` (`packages.overlay`).
- **NO Gameplay Automation:** Never simulate mouse clicks, keystrokes, auto-accept queue, auto-pick champions/augments, auto-buy items, or auto-cast abilities.
- **NO Hidden Information or Cooldown Tracking:** Never track or display enemy ability cooldowns, summoner spell timers, ultimate timers, or fog-of-war / hidden state data.
- **NO Live Tactical Callouts:** Never emit real-time combat instructions or power-spike alerts (e.g., *"Enemy hit level 6"*, *"Engage now"*).
- **NO Champ Select De-anonymization:** Never attempt to unmask anonymized teammates (`Ally 1`, `Ally 2`, etc.) where Riot enforces lobby anonymity.
- **NO Unapproved Local Probing Outside Official Surfaces:** Only consume:
  1. Overwolf Game Events Provider (`packages.gep` for Game ID `5426`).
  2. Riot's documented local Live Client Data API (`https://127.0.0.1:2999/liveclientdata/*`).
  3. Riot's local LCU API (strictly read-only for local champion select / end-of-game state, never modifying game client behavior).
  4. Static/curated or user-consented aggregate augment datasets.

### Required Compliance & UX Standards
- **Non-Endorsement Disclaimer:** Display Riot Games' standard non-endorsement notice in the desktop app and about/settings screen (*"Mayhem Aide isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties..."*).
- **Non-Intrusive Overlay:** In-game HUD must be toggleable via hotkey, support click-through/passthrough when not interacted with, and never flash or steal input focus during active gameplay.
- **Riot Developer Portal Approval:** Before any public release, register and obtain formal Riot Games Third-Party App approval (required even without public Riot REST API usage) and pass Overwolf Appstore review.

---

## 2. Tech Stack & Architecture Boundaries

### Stack
- **Shell & Overlay Runtime:** `@overwolf/ow-electron` (TypeScript, Chromium/Electron main + preload + renderer)
- **Native Core:** Rust (`rust/mayhem-core`) compiled to a Node native addon (`.node`) via **`napi-rs`**
- **Data Sources:** Overwolf GEP (`gep` package, Game ID `5426`), local Live Client Data API, curated JSON/SQLite augment database

### Process Separation Rules
1. **Electron Main Process (`app/src/main/`)**
   - Owns Overwolf package lifecycle (`overlay`, `gep`), window management, hotkeys, and loading the Rust `napi-rs` addon.
   - Only process allowed to call Rust native functions or talk to local HTTP endpoints (`127.0.0.1:2999` / LCU).
2. **Preload Script (`app/src/preload/`)**
   - Must enforce `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true` (or strict preload-only IPC).
   - Expose a minimal, typed `window.mayhemApi` surface via `contextBridge`.
3. **Renderer UI (`app/src/renderer/`)**
   - Pure HTML/CSS/TS (or framework of choice later). Zero direct Node.js, filesystem, or native addon access.
4. **Rust Native Core (`rust/mayhem-core/`)**
   - Owns all domain logic: champion/augment models, synergy scoring, build/augment filtering, Live Client Data JSON parsing, and local state transitions.
   - Must remain pure, deterministic, and unit-tested (`cargo test`) with **zero** OS process injection, window hooking, or unsafe memory tricks.

---

## 3. Product Requirements Document (PRD) — MVP

### Problem Statement
ARAM: Mayhem combines ARAM's fast pace with Arena-style **Augments**, creating constant mid-match decision overload under a short selection timer. Because Riot does not expose ARAM: Mayhem match history in the public Riot API, major companion apps have poor or missing Mayhem-specific augment guidance.

### Target Audience
- Regular and semi-casual ARAM: Mayhem players who alt-tab to tier lists or guess augment synergies mid-game.
- Players who play in Exclusive Fullscreen (why `ow-electron` is chosen over a borderless-only overlay).

### MVP Scope (v0.1)
1. **Automatic Game Detection & Mode Filtering**
   - Detect League of Legends (`5426`) via Overwolf `overlay` + `gep`.
   - Detect current game mode and champion (via GEP `gameMode` / `live_client_data` or `127.0.0.1:2999`).
   - Gracefully stand down or show minimal status when not in ARAM / ARAM: Mayhem.
2. **In-Game Overlay HUD (Hotkey Toggleable)**
   - Compact, unobtrusive overlay showing your current champion's **Top Augments by Tier** (Prismatic / Gold / Silver) and **Synergy Tags** (e.g., *On-Hit*, *Burn*, *Crit*, *Heal/Shield*, *Ability Haste*).
   - Fast **Augment Quick-Search / Filter** when an augment selection round pops up: type 2–3 letters (or filter by tier) to instantly check how a specific augment scores on your champion and what it combos with.
   - Note anti-synergies / warnings (e.g., *"Does not proc on DoT ticks"* or *"Conflicts with X"*).
3. **Desktop Companion Window**
   - Status indicator (Overwolf Overlay active, GEP connected, Rust core loaded).
   - Offline/pre-game Champion & Augment explorer so users can theorycraft between queues.
   - Clear compliance & privacy notice + Riot legal disclaimer.

### Out of Scope for MVP (Post-MVP Ideas)
- Crowdsourced opt-in post-game telemetry backend (to compute real empirical win rates).
- Multi-archetype Bayesian build pivots & offline-trained Factorization Machine synergy embeddings — see [`docs/ml-and-data-roadmap.md`](./docs/ml-and-data-roadmap.md) for the full technical design, GEP keys, cold-start data roadmap, and compliance matrix.
- Enemy/ally augment combo summaries (only from visible in-game scoreboard data).
- Auto-updating remote augment data bundle (CDN JSON with version checks).
- Monetization / Overwolf `<owadview/>` (strictly opt-in and compliant if ever added).

---

## 4. Coding & Repo Conventions
- **Open-Source Safety:** Never commit API keys, `.env`, or Overwolf developer credentials (`OW_CLI_EMAIL`, `OW_CLI_API_KEY`).
- **Rust Quality:** Run `cargo test` and `cargo clippy` on `rust/mayhem-core` for every change to core scoring/parsing logic.
- **TypeScript Quality:** Keep IPC channels strongly typed in `app/src/shared/types.ts`.
- **Modularity:** Keep Overwolf-specific calls isolated in `app/src/main/overwolf-bridge.ts` so business logic stays testable without launching League.
