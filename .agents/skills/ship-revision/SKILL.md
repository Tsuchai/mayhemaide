---
name: ship-revision
description: Verify a code revision (Rust tests, Clippy, Web/WASM build, Electron TypeScript/native build, secret check), then commit and push to the remote repository once everything passes.
---

# Ship Revision (Verify, Commit & Push)

Use this workflow when a code revision looks good and is ready to commit and push.

## 1. Pre-flight Verification
Run all quality checks before staging anything:
1. **Rust workspace tests & linter:**
   ```powershell
   cargo test --manifest-path rust/Cargo.toml
   cargo clippy --manifest-path rust/Cargo.toml --all-targets -- -D warnings
   ```
2. **Web App & WASM build (Primary target):**
   ```powershell
   npm run build:web
   ```
3. **Electron TypeScript & assets build (Overlay/Desktop target):**
   ```powershell
   npm run build:ts
   ```
4. **Native addon build (if Rust or `mayhem-napi` code changed):**
   ```powershell
   npm run build:native
   ```
   *(If `EPERM` occurs on `.node`, remind the user to close the running Electron app and retry.)*

If any check fails, stop and fix the issue before committing.

## 2. Review Changes & Safety Check
1. Run `git status` and `git diff --stat` to inspect modified and untracked files.
2. Verify no forbidden files are staged or untracked (per `AGENTS.md` Section 4):
   - No `.env`, API keys, or Overwolf credentials (`OW_CLI_EMAIL`, `OW_CLI_API_KEY`).
   - No accidental build artifacts (`web/dist/`, `web/src/wasm/`, `app/dist/`, `*.node`) or temp files.

## 3. Commit & Push
1. Stage the intended files (`git add <files>` or `git add -A` after verifying `git status`).
2. Write a concise, descriptive commit message summarizing *what* changed and *why*:
   ```powershell
   git commit -m "<type>: <short summary>"
   ```
3. Push to the current branch's remote:
   ```powershell
   git push
   ```
4. Report the commit hash, branch, and summary back to the user.
