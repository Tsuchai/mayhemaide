# Mayhem Aide

A compliant, open-source in-game overlay for **League of Legends — ARAM: Mayhem**, built with **`@overwolf/ow-electron`** (safe fullscreen overlay + Game Events Provider) and **Rust** via **`napi-rs`** (fast, deterministic augment scoring and data engine).

> **Legal Disclaimer:** Mayhem Aide isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

---

## Architecture

- **`src/main/`** — Electron + `@overwolf/ow-electron` main process (lifecycle, overlay window injection, GEP listeners, IPC handlers).
- **`src/preload/`** — Locked-down `contextBridge` preload script (`contextIsolation: true`, `nodeIntegration: false`).
- **`src/renderer/`** — Desktop companion view (`desktop/`) and in-game HUD overlay (`overlay/`).
- **`crates/mayhem-core/`** — Rust `napi-rs` native addon providing champion/augment data models, synergy scoring, and Live Client Data parsing.
- **`AGENTS.md`** — High-level rules, anti-ban/Vanguard compliance policy, and MVP PRD.

---

## Prerequisites

1. **Node.js 20+ (LTS)** and **npm** (required for `@overwolf/ow-electron` and `@napi-rs/cli`).
2. **Rust toolchain** (`rustc` & `cargo` — already verified on this machine).
3. **Overwolf Developer Account** (needed for local `ow-electron` Dev Mode to load `overlay` and `gep` packages unpacked).

---

## Setup & Development

1. **Install Node dependencies:**
   ```powershell
   npm install
   ```

2. **Build the Rust native addon (`crates/mayhem-core`):**
   ```powershell
   npm run build:native
   ```
   *(Or run `cargo test` to run Rust unit tests directly without building the `.node` binary.)*

3. **Build TypeScript & copy renderer assets:**
   ```powershell
   npm run build
   ```

4. **Configure Overwolf Dev Mode credentials** (see `.env.example`):
   ```powershell
   $env:OW_CLI_EMAIL = "you@example.com"
   $env:OW_CLI_API_KEY = "your-overwolf-dev-api-key"
   ```

5. **Run with `ow-electron`:**
   ```powershell
   npm start
   ```

---

## Best Practices for Staying Ban-Safe

See [`AGENTS.md`](./AGENTS.md) for the complete ruleset. In short:
- Never touch game memory or write custom DirectX hooks; use `app.overwolf.packages.overlay` only.
- Never automate clicks, keys, picks, or buys.
- Never track enemy cooldowns or expose hidden information.
- Register your app with Riot's Developer Portal and Overwolf Appstore before distributing publicly.
