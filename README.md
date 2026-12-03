# Mayhem Aide

A compliant, open-source companion for **League of Legends — ARAM: Mayhem**, powered by a shared **Rust** domain & synergy scoring engine (`rust/mayhem-core`) across two targets:

1. **Web App (`web/` + `rust/mayhem-wasm`) — *Primary Release Focus***: Zero-install browser explorer running Rust compiled to **WebAssembly (`wasm-bindgen`)** with Vite, built for pre-game theorycrafting and second-screen/mobile lookup while Riot & Overwolf desktop reviews are pending.
2. **In-Game Overlay & Desktop App (`app/` + `rust/mayhem-napi`) — *Parallel Track***: Safe Exclusive-Fullscreen HUD and Game Events Provider integration built on **`@overwolf/ow-electron`** and **`napi-rs`**.

> **Legal Disclaimer:** Mayhem Aide isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

---

## Architecture

- **`rust/mayhem-core/`** — Shared pure-Rust domain engine: champion/augment/item models, synergy scoring, per-champion capability pool filtering, build recommendations, and Live Client Data parsing.
- **`rust/mayhem-wasm/`** — `wasm-bindgen` bindings exposing `mayhem-core` to the browser with camelCase DTOs.
- **`web/`** — Standalone Vite + TypeScript web explorer powered client-side by `mayhem-wasm` (zero backend required).
- **`rust/mayhem-napi/`** — `napi-rs` native Node addon exposing `mayhem-core` to Electron.
- **`app/`** — `@overwolf/ow-electron` desktop companion (`src/renderer/desktop/`), in-game HUD overlay (`src/renderer/overlay/`), locked-down `contextBridge` preload (`src/preload/`), and main process (`src/main/`).
- **`scripts/sync-data.mjs` & `data/`** — Patch sync pipeline (Data Dragon + CommunityDragon `kiwi` + curated rules) generating `data/bundle.json` and downloading icons to `assets/icons/`.
- **`AGENTS.md`** — High-level rules, anti-ban/Vanguard compliance policy, architecture boundaries, and dual-track PRD.

---

## Quick Start — Web App (Primary)

No Overwolf account or game client is required to develop or build the web app.

### Prerequisites
1. **Node.js 20+ (LTS)** and **npm**.
2. **Rust toolchain** (`rustc`, `cargo`, and the `wasm32-unknown-unknown` target: `rustup target add wasm32-unknown-unknown`).
3. **`wasm-pack`** (`cargo install wasm-pack`).

### Setup & Run
1. **Install dependencies:**
   ```powershell
   npm install
   npm --prefix web install
   ```

2. **Sync icons** *(needed once on a fresh clone since `assets/icons/` is gitignored)*:
   ```powershell
   npm run sync:icons
   ```
   *(Use `npm run sync:data` when updating `data/bundle.json` for a new League patch.)*

3. **Compile Rust → WASM and start the Vite dev server:**
   ```powershell
   npm run build:wasm
   npm run dev:web
   ```
   *(Or build and preview the production static bundle with `npm run build:web` followed by `npm run preview:web`.)*

### Deployment (GitHub Pages)
Pushes to `main` trigger [`.github/workflows/deploy-web.yml`](./.github/workflows/deploy-web.yml), which syncs bundle icons, runs Rust/script tests + Clippy, compiles `mayhem-wasm` + Vite (`base: './'`), and deploys `web/dist/` to **GitHub Pages**.
- One-time repo setting on GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

---

## Desktop & Overlay Setup (`ow-electron` Parallel Track)

Developing the unpacked in-game overlay additionally requires **Windows** and an **Overwolf Developer Account** to load `overlay` and `gep` packages in Dev Mode.

1. **Install `app/` and `mayhem-napi` dependencies:**
   ```powershell
   npm --prefix rust/mayhem-napi install
   npm --prefix app install
   ```

2. **Build the Rust native addon + Electron TypeScript/assets:**
   ```powershell
   npm run build
   ```

3. **Configure Overwolf Dev Mode credentials** (see `.env.example`):
   - **Pre-QA (approved dev status on `dev.overwolf.com`):**
     ```powershell
     $env:OW_DEV_KEY = "your-developer-key"
     ```
   - **Post-QA (Developer Console access):**
     ```powershell
     $env:OW_CLI_EMAIL = "you@example.com"
     $env:OW_CLI_API_KEY = "your-overwolf-dev-api-key"
     ```

4. **Launch with `ow-electron`:**
   ```powershell
   npm start
   ```

> See [`docs/cc.md`](./docs/cc.md) for the full command reference across Web, Rust, Data Sync, and Overwolf Dev Mode.

---

## Common Commands (When to Run What)

| When you change... | Command | What it does |
| --- | --- | --- |
| `web/src/` or `web/index.html` | `npm run dev:web` | Starts Vite dev server with instant HMR for the web app. |
| `rust/mayhem-core/`, `rust/mayhem-wasm/`, or `data/bundle.json` (for Web) | `npm run build:wasm` | Recompiles `mayhem-wasm` into `web/src/wasm/`. |
| Ready to test/ship the Web App | `npm run build:web` | Runs `build:wasm` + TypeScript check + `vite build` into `web/dist/`. |
| New League patch / icons / `data/curated/*.json` | `npm run sync:data` | Fetches DDragon/CDragon data, downloads missing icons to `assets/icons/`, and rebuilds `data/bundle.json`. |
| `data/curated/*.json` (no internet) | `npm run sync:data:offline` | Rebuilds `data/bundle.json` from cached `data/raw/*.json` without network calls. |
| `app/src/` (Electron TS, HTML, CSS) | `npm run build:ts` | Compiles main/preload/renderer TS and copies HTML/CSS/icons to `app/dist/renderer/`. |
| `rust/mayhem-core/` or `rust/mayhem-napi/` (for Electron) | `npm run build:native` | Recompiles the `.node` native addon *(close the running Electron app first on Windows to avoid `EPERM` lock)*. |
| Iterating on `app/src/` or `data/curated/` | `npm run dev` | Watches `app/src/` and `data/curated/` and auto-runs `build:ts` / `sync:data:offline` on save. |
| Before committing any changes | `npm run test:rust` & `npm run clippy` | Runs Rust workspace unit tests and linter (`-D warnings`). |

---

## Best Practices for Staying Ban-Safe & Riot-Compliant

See [`AGENTS.md`](./AGENTS.md) for the complete ruleset. In short:
- **Web App:** Runs 100% outside the game client on static DDragon/CDragon data with Riot's non-endorsement notice; never use unauthorized SGP/LCU match-history crawlers.
- **Overlay (`app/`):** Never touch game memory or write custom DirectX hooks; use `app.overwolf.packages.overlay` only, and obtain Riot Developer Portal + Overwolf Appstore approval before public binary distribution.
- **All Targets:** Never automate clicks, keys, picks, or buys, and never track enemy cooldowns or expose hidden information.
