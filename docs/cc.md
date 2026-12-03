# Common Commands (`cc.md`)

Quick-reference guide for initializing, developing, testing, and building **Mayhem Aide** across the **Web App (`web/` + `rust/mayhem-wasm`)** and the **Desktop & Overlay App (`app/` + `rust/mayhem-napi`)** on Windows (PowerShell).

---

## 1. Initial Setup — Web App (Primary)

No Overwolf credentials are needed for the web app:

```powershell
# 1. Ensure Rust WASM target & wasm-pack are installed (once per machine)
rustup target add wasm32-unknown-unknown
cargo install wasm-pack

# 2. Install root & web Node dependencies
npm install
npm --prefix web install

# 3. Download icons for the committed data/bundle.json (once on fresh clone)
npm run sync:icons

# 4. Compile Rust -> WebAssembly (outputs to web/src/wasm/)
npm run build:wasm

# 5. Start the Vite dev server
npm run dev:web
```

---

## 2. Web App Daily Development & Production Build

| Command | Purpose |
| --- | --- |
| `npm run dev:web` | Starts the Vite dev server for `web/` with instant HMR on TS/HTML/CSS edits. |
| `npm run build:wasm` | Compiles `rust/mayhem-wasm` (`wasm-pack --target web`) into `web/src/wasm/`. Re-run after editing Rust code or `data/bundle.json`. |
| `npm run build:web` | Full production web build (`build:wasm` + `tsc --noEmit` + `vite build` into `web/dist/`). |
| `npm run preview:web` | Serves the production `web/dist/` bundle locally via `vite preview`. |

---

## 3. Data Sync (Shared by Web & Overlay)

| Command | Purpose |
| --- | --- |
| `npm run sync:data` | Fetches live DDragon/CDragon data, downloads missing icons to `assets/icons/`, and rebuilds `data/bundle.json`. |
| `npm run sync:icons` | Downloads missing `assets/icons/` strictly for the committed `data/bundle.json` without mutating `bundle.json` (used in CI & fresh clones). |
| `npm run sync:data:pbe` | Syncs against CommunityDragon `pbe` branch for upcoming patch testing. |
| `npm run sync:data:offline` | Rebuilds `data/bundle.json` from cached `data/raw/*.json` and `data/curated/*.json` without network calls. |
| `npm run test:scripts` | Runs Node unit tests for `scripts/sync-data.mjs`. |

> **Note for Web App:** Because `mayhem-wasm` embeds `data/bundle.json` at compile time, run `npm run build:wasm` after updating `data/bundle.json` so the browser picks up the new bundle.

---

## 4. Rust Workspace Testing & Linting

Run before committing changes to `rust/` (`mayhem-core`, `mayhem-wasm`, `mayhem-napi`):

```powershell
# Run all workspace unit tests
npm run test:rust
# (equivalent to: cargo test --manifest-path rust/Cargo.toml)

# Run Clippy across all workspace crates & targets with warnings as errors
npm run clippy
# (equivalent to: cargo clippy --manifest-path rust/Cargo.toml --all-targets -- -D warnings)
```

---

## 5. Desktop & Overlay Track (`app/` on `ow-electron`)

### Initial Desktop Setup

```powershell
# 1. Install native addon & Electron app dependencies
npm --prefix rust/mayhem-napi install
npm --prefix app install

# 2. Build the Rust .node addon (rust/mayhem-napi) + Electron TypeScript/assets (app/)
npm run build
```

### Overwolf Dev Mode Credentials

`ow-electron` requires Dev Mode credentials in your environment to load `gep` and `overlay` packages unpacked.

**Pre-QA (Approved Dev Status on `dev.overwolf.com`):**
```powershell
$env:OW_DEV_KEY = "your-developer-key"
npm start
```

Optional — persist across terminals for your Windows user (restart terminal/IDE after running):
```powershell
[Environment]::SetEnvironmentVariable("OW_DEV_KEY", "your-developer-key", "User")
```

**Post-QA (Overwolf Developer Console):**
```powershell
$env:OW_CLI_EMAIL = "you@example.com"
$env:OW_CLI_API_KEY = "your-overwolf-api-key"
npm start
```

### Desktop & Overlay Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Watches `app/src/` and `data/curated/` and auto-runs `build:ts` / `sync:data:offline` on save. |
| `npm run build:ts` | Compiles main/preload/renderer TypeScript and copies HTML/CSS/icons to `app/dist/renderer/`. |
| `npm run build:native` | Rebuilds the release `.node` native addon *(close the running Electron app first on Windows to avoid `EPERM` file locks)*. |
| `npm run build:native:debug` | Rebuilds the debug `.node` native addon (reads `data/bundle.json` from disk on reload). |
| `npm run build` | Full desktop build (`build:native` + `build:ts`). |
| `npm start` | Launches the desktop/overlay app via `ow-electron .`. |
| `npm run build:ow-electron` | Builds local `ow-electron` distributable without publishing. |
