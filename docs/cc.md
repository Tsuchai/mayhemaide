# Common Commands (`cc.md`)

Quick-reference guide for initializing, developing, testing, and running **Mayhem Aide** on Windows (PowerShell).

---

## 1. Initial Setup

Run these once after cloning the repository (or after pulling dependency / Rust changes):

```powershell
# 1. Install root Node dependencies
npm install

# 2. Build the Rust native addon (crates/mayhem-core)
npm run build:native

# 3. Compile TypeScript (main, preload, renderer) and copy renderer assets
npm run build:ts
```

> Or run `npm run build` to run `build:native` and `build:ts` together.

---

## 2. Overwolf Dev Mode & Launching the App

`ow-electron` requires Dev Mode credentials in your process environment to load the `gep` and `overlay` packages unpacked.

### Pre-QA (Approved Dev Status on `dev.overwolf.com`)

Set per PowerShell session (recommended):
```powershell
$env:OW_DEV_KEY = "your-developer-key"
npm start
```

Optional — persist across terminals for your Windows user (restart terminal/IDE after running):
```powershell
[Environment]::SetEnvironmentVariable("OW_DEV_KEY", "your-developer-key", "User")
```

### Post-QA (Overwolf Developer Console)

```powershell
$env:OW_CLI_EMAIL = "you@example.com"
$env:OW_CLI_API_KEY = "your-overwolf-api-key"
npm start
```

---

## 3. Daily Development & Builds

| Command | Purpose |
| --- | --- |
| `npm run dev` | Watches `src/` and `data/curated/` and auto-runs `build:ts` / `sync:data:offline` on save. |
| `npm run build:ts` | Compiles main/preload/renderer TypeScript and copies HTML/CSS/icons to `dist/renderer/`. |
| `npm run build:native` | Rebuilds the release `.node` native addon *(close the running app first on Windows to avoid `EPERM` file locks)*. |
| `npm run build:native:debug` | Rebuilds the debug `.node` native addon (faster Rust compile during iteration). |
| `npm run build` | Full build (`build:native` + `build:ts`). |
| `npm start` | Launches the app via `ow-electron .`. |

---

## 4. Data Sync

| Command | Purpose |
| --- | --- |
| `npm run sync:data` | Fetches DDragon/CDragon data, downloads missing icons to `assets/icons/`, and rebuilds `data/bundle.json`. |
| `npm run sync:data:offline` | Rebuilds `data/bundle.json` from cached `data/raw/*.json` and `data/curated/*.json` without network calls. |

---

## 5. Rust Testing & Linting

Run before committing changes to `crates/mayhem-core/`:

```powershell
# Run Rust unit tests
cargo test --manifest-path crates/mayhem-core/Cargo.toml

# Run Clippy with warnings treated as errors
cargo clippy --manifest-path crates/mayhem-core/Cargo.toml -- -D warnings
```

---

## 6. Packaging

```powershell
# Build local ow-electron distributable without publishing
npm run build:ow-electron
```
