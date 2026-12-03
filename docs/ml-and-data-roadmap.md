# ML Synergy Engine, Data Pipeline & Compliance Roadmap

Design specification and reference notes for evolving **Mayhem Aide** from static tag-based scoring (MVP v0.1) to an adaptive, multi-archetype build & synergy engine backed by compliant data pipelines.

> **Status:** Post-MVP Architecture & Research Reference (do not violate [`AGENTS.md`](../AGENTS.md) Sections 1 & 2 when implementing any phase below).

---

## 1. Ecosystem Context: Why ARAM: Mayhem Data Is Hard

1. **Public Riot API (`match-v5`) Restriction:**
   - Riot's `match-v5` endpoint intentionally returns `HTTP 403 Forbidden` for ARAM: Mayhem match IDs (`RiotGames/developer-relations` Issue `#1109`).
   - Standalone stats websites (e.g., `mayhemmeta.com`) bypass this by running single-shard client/SGP match-history crawlers (`*.pp.sgp.pvp.net` using extracted League Client `/entitlements/v1/token` JWTs). **Do NOT replicate SGP/LCU crawling** — Riot bans crawler accounts and rejects apps on the Riot Developer Portal that rely on unauthorized client scraping.
2. **Per-Champion Augment Pool (`Available` vs. `Unavailable`):**
   - Riot does **not** publish per-champion augment allowlists in Data Dragon or CommunityDragon. Different champions have different valid pool sizes based on kit capabilities (e.g., `117` valid augments on Kayle vs. `155` on Cho'Gath out of `~234` total Mayhem augments).
   - CommunityDragon stores ARAM: Mayhem data under Riot's internal codename **`kiwi`** (`rcp-be-lol-game-data/global/default/v1/kiwi-hub.json` and `augment-lists.json`), distinct from Arena's codename **`cherry`** (`cdragon/arena/en_us.json` / `cherry-augments.json`).
   - Roughly 85–90% of per-champion exclusions come from deterministic mechanical capability gates (`melee`/`ranged`, `mana`/`manaless`, `immobilize`/`hard-cc`, `dash`/`blink`, `ally-heal`/`ally-shield`, `summon`/`pet`, `ultimate-cast`), with the remainder discoverable via zero-pick observation (`picks == 0` once a champion has `100+` games).
3. **Combinatorial Sparsity & Blended-Archetype Bias (Why Naive Win-Rate Tables Fail):**
   - `173 champions × ~140 1st augments × ~140 2nd augments × ~80 completed items` yields hundreds of millions of combinations. Even 200K matches/patch leaves niche pivots with `< 5` samples.
   - **Simpson's Paradox on flex champions (e.g., Xin Zhao):** Xin Zhao can build **AD Bruiser**, **AP On-Hit Drain-Tank** (passive heal + W/E/R AP scalings), or **CC/Item Tank**. Raw `Xin Zhao × AP Augment` win rates look artificially poor (`~45%`) when 70% of players take an AP augment and still buy AD bruiser items, masking the high win rate of players who actually pivot into `Nashor's Tooth + Riftmaker + Spirit Visage`.

---

## 2. "Light ML" Architecture (Offline Training → `< 0.1ms` Rust/WASM Inference)

No Python/ONNX runtime is ever shipped in the WebAssembly bundle (`web/`) or Electron app (`app/`). All learning runs **offline** in a build/pipeline script, exporting `~30 KB` of weights into `data/bundle.json` for pure deterministic math in `rust/mayhem-core` (compiled identically to `mayhem-wasm` and `mayhem-napi`).

### 2.1 Multi-Archetype Champion Profiles & Bayesian Softmax Pivot

Instead of a single flat `preferred_tags: Vec<String>` on `ChampionProfile` (`rust/mayhem-core/src/models.rs`), model each champion with **1–3 Build Archetypes** seeded from CommunityDragon spell scaling ratios (AD, AP, bonus HP, heal/shield, CC, on-hit) and refined via item-build clustering:

```json
{
  "id": "xinzhao",
  "archetypes": [
    {
      "id": "ad-bruiser",
      "label": "AD Bruiser",
      "prior": 0.65,
      "tags": ["ad", "ability-haste", "bruiser"],
      "core_items": ["6610", "3053", "3071"]
    },
    {
      "id": "ap-drain",
      "label": "AP Drain-Tank",
      "prior": 0.15,
      "tags": ["ap", "attack-speed", "on-hit", "heal-shield"],
      "core_items": ["3115", "4633", "3065"]
    },
    {
      "id": "cc-item-tank",
      "label": "CC / Item Tank",
      "prior": 0.20,
      "tags": ["tank", "hp", "immobilize", "item-haste"],
      "core_items": ["3084", "2502", "3119"]
    }
  ]
}
```

#### Live Posterior Update (Softmax / Bayes Rule)
Given the player's currently locked augments and purchased items $H = \{a_1, \dots, i_1, \dots\}$, update the active archetype weights dynamically:

$$P(k \mid H) = \frac{\pi_k \exp\bigl(\beta \cdot \text{Affinity}(k, H)\bigr)}{\sum_{j} \pi_j \exp\bigl(\beta \cdot \text{Affinity}(j, H)\bigr)}$$

- **Round 1 Augment Evaluation (Pre-Commitment):** Score each offered augment $a$ against the **best archetype it unlocks** ($\max_k \text{Score}(a \mid k)$) rather than penalizing off-meta archetypes by low prior $\pi_k$. Tag swing augments in the UI with the pivot they enable (e.g., `S-Tier · Unlocks AP Drain-Tank`).
- **Post-Lock Item & Round 2–4 Pivoting:** Once the player locks an AP/Attack-Speed swing augment (e.g., *Master of Duality* or *Marksmage*), $P(\text{ap-drain} \mid H)$ jumps from `0.15 -> 0.85`, automatically shifting the Top 3 Next-Item strip and subsequent augment synergy grades toward that archetype.

---

### 2.2 Factorization Machine (FM) / Low-Rank Synergy Embeddings

To generalize across unseen `(Champion, Augment_1, Augment_2, Item)` combinations, assign every entity $i$ (each champion, augment, and completed item; `~530` entities total):
- A scalar **base strength** $w_i \in \mathbb{R}$
- A low-rank **synergy embedding** $\mathbf{v}_i \in \mathbb{R}^{d}$ ($d = 12$ floats, initialized from curated tag vectors and trained via regularized logistic regression / SGD on match win/loss outcomes)

For any build state $S = \{\text{champ}, a_1, a_2, \dots, \text{item}_1, \dots\}$:

$$\text{Score}(S) = w_0 + \sum_{i \in S} w_i + \sum_{i < j \in S} \langle \mathbf{v}_i, \mathbf{v}_j \rangle$$

*(Computable in $O(|S| \cdot d)$ linear time using the standard FM identity $\frac{1}{2}\sum_{f=1}^{d}\bigl((\sum_{i \in S} v_{i,f})^2 - \sum_{i \in S} v_{i,f}^2\bigr)$.)*

**Why FM works on small datasets:**
- Even if `Xin Zhao + Ethereal Weapon + Riftmaker` has `0` direct matches this patch, $\mathbf{v}_{\text{EtherealWeapon}}$ and $\mathbf{v}_{\text{Riftmaker}}$ align from games on Gwen/Volibear/Jax, and $\mathbf{v}_{\text{XinZhao}}$ shares AP-on-hit dimensions with those champions.
- **Bundle size:** `530 entities × 13 floats` ≈ **28 KB** in `data/bundle.json`.

---

### 2.3 Cross-Patch Decay: Splitting "Base Power" ($w_i$) vs. "Synergy Geometry" ($\mathbf{v}_i$)

95% of League balance patches adjust numeric tuning (cooldowns, base damage, % numbers) without changing *what mechanically combos with what*:
- **Synergy Vectors ($\mathbf{v}_i$) — Multi-Patch Memory:** Train $\mathbf{v}_i$ across **4–6 patches** of historical matches with gentle patch decay ($\gamma \approx 0.85$ per patch). *Apex Inventor* still combos with *Heartsteel* and *Unending Despair* even if its Item Haste number is nerfed.
- **Base Weights ($w_i$) — Patch-Diff Aware Decay:** In `scripts/sync-data.mjs`, diff new DDragon/CDragon JSON tooltips against the prior patch:
  1. **Unchanged entities (~90% of game):** Carry prior $w_i$ with high weight (`0.75`).
  2. **Number-tuned entities:** Keep $\mathbf{v}_i$, downweight prior $w_i$ (`0.20`) so tier grades re-stabilize within `~500–1,000` matches on the new patch.
  3. **Mechanically reworked text:** Reset both $w_i$ and $\mathbf{v}_i$ to deterministic tag priors.

---

### 2.4 Hierarchical Shrinkage for Small First-Party Samples

Before full FM training (or alongside it when sample counts are small), pool empirical win rates across 3 levels using Empirical Bayes pseudo-counts ($k \approx 40$):
1. **Global Augment rate** (`234` buckets — converges around `~500–1,000` matches).
2. **Archetype / Tag-Group × Augment rate** (`~1,400` buckets — converges around `~2,000` matches).
3. **Champion × Augment rate** (`~24,000` buckets — dominates at `100+` picks):

$$\text{Blended}(c, a) = \frac{n_{c,a} \cdot \widehat{\text{WR}}_{c,a} + k \cdot \text{Prior}_{\text{archetype}, a}}{n_{c,a} + k}$$

*(Note: When computing `Win Rate Diff` on raw stats in `rust/mayhem-core/src/engine.rs`, prefer $WR(A) - WR(\neg A)$ shrunk toward `0` when $\neg A$ is tiny, rather than $WR(A) - WR_{\text{all}}$, so 30%+ pick-rate augments aren't compared against themselves.)*

---

## 3. Data Sourcing, Cold-Start Flywheel & Licensing Notes

### 3.1 Cold-Start Math
- Every 1 completed ARAM: Mayhem match contains **all 10 participants'** champions, final items, picked augments, and win/loss (`10x` sample multiplier).
- **Solo play (`~140` games/patch)** yields only `~8` games per champion — too small for raw `Champion × Augment` rates.
- **~25–30 daily active users** (`~1,500+` matches/patch) is enough to fit **Global + Archetype-level weights ($w_i$)**.
- **~250–300 daily active users** (`~17,500+` deduplicated matches/patch) yields `~1,000` games per champion, making first-party telemetry completely self-sustaining.

### 3.2 `czgreat/aramhex-data` Licensing: Web App vs. Overwolf Appstore Catch
- `github.com/czgreat/aramhex-data` publishes clean `patches/<patch>/normal/{heroes,hero_augments,augments,core_builds,hero_items}.json` snapshots mapped by Riot numeric IDs under **`CC BY-NC 4.0` (NonCommercial)**.
- **Public Web App (`web/` — Primary Focus):** A free, ad-free standalone web app qualifies as **NonCommercial** under `CC BY-NC 4.0`, allowing immediate public launch while Riot/Overwolf desktop review is pending—**provided** visible attribution to `czgreat/aramhex-data` (`CC BY-NC 4.0`) is displayed in the site footer/about notice and no commercial ads/subscriptions are placed on the site without explicit permission.
- **Overwolf Appstore Catch (`app/` — Parallel Track):** Overwolf **mandates monetization** (Overwolf Ads `<owadview/>` or Tebex subscriptions) on all public Appstore apps; unmonetized public store apps are rejected. A monetized Overwolf Appstore app is considered **commercial use**, so you **cannot** bundle `CC BY-NC 4.0` derived tables in a public Overwolf release unless you:
  1. Obtain explicit written permission from `czgreat` (recommended — simple GitHub issue/email request with attribution), **OR**
  2. Use it strictly offline during dev to verify uncopyrightable game-mechanic facts (e.g., validating per-champion `0`-pick `unavailable` pools alongside CommunityDragon `kiwi` capability rules), **OR**
  3. Ship on the free, ad-free Web App (and/or an ad-free GitHub beta with `CC BY-NC 4.0` attribution) first while building up first-party opt-in telemetry, then switch Overwolf builds 100% to first-party weights before enabling Overwolf ads.

### 3.3 First-Party Opt-In Post-Game Collector (Post-MVP, Desktop Track)
1. **User Value Hook:** Offer a **Personal ARAM: Mayhem Match History & Champion/Augment Tracker** in the Desktop Companion window (since Riot hides games past the last 20 in-client and blocks OP.GG web profiles).
2. **Strictly Local End-of-Game Read:** On match completion, read `GET /lol-end-of-game/v1/eog-stats-block` from the local LCU (read-only, 1 request per finished game; **never** query other PUUIDs or SGP endpoints).
3. **Zero-PII Opt-In Upload:** Only if the user explicitly opts in, strip all player identifiers (`puuid`, `riotId`, `summonerName`) on the client, compute `game_hash = SHA256(platformId + ":" + gameId)` for server-side deduplication (`ON CONFLICT (game_hash) DO NOTHING`), and upload only anonymous participant tuples `{ champion_id, win, augments[], items[] }`.

---

## 4. Overwolf GEP Scanning & Riot Compliance Reference

### 4.1 Overwolf GEP Runtime & Keys (`app/` Desktop Track)
- **Distribution Requirement:** Unpacked `ow-electron` runs `packages.gep` and `packages.overlay` locally via whitelisted Dev Mode credentials (`OW_CLI_EMAIL` / `OW_CLI_API_KEY` obtained after submitting an initial concept pitch to Overwolf DevRel). Packaged `.exe` builds disable Dev Mode and **require** Overwolf Console signing (`OW_BUILD_KEY`) + Riot approval for `gep`/`overlay` to load on end-user machines.
- **Augment GEP Events (`app/src/main/overwolf-bridge.ts`):**
  - Under `feature: "augments"`, listen in `gep.on('new-info-update')` for `category === "me"`:
    - `key === "augments"` → Offered augment cards currently on screen (`{"augment_1":{"name":"..."}, ...}`).
    - `key === "picked_augment"` → Locked-in player slots (`{"slot_1":{"name":"..."}, "slot_2":{"name":"..."}, ...}`).
  - Check `https://game-events-status.overwolf.com/5426_prod.json` (and verify LoL `5426` vs. Arena sub-ID `21556` behavior in live Dev Mode). Always keep manual search / 1-click *"Lock as My Augment"* in the UI as a patch-day fallback when GEP offsets are updating.

### 4.2 Feature Compliance Matrix (Web App + Riot Developer Portal + Overwolf Review)

Precedents on Overwolf: **LoLTheory** (approved dynamic Top-3 next-item overlay adapting to current items & visible scoreboard), **Mobalytics / Blitz** (approved composite `S / A / B / C` augment grades + synergy badges), and **TFTAcademy** (visual item/comp planner).

| Feature / Metric | Public Web App (`web/`) | In-Game Overlay (`app/`) | Desktop Companion (`app/`) | Compliance Status & Design Rule |
| :--- | :---: | :---: | :---: | :--- |
| **Composite Synergy Grade (`S / A / B / C`)** | Yes | Yes | Yes | **Safe** — must be a composite model (tags + archetype fit + weights), not a raw 1:1 alias for win rate. |
| **Generic / Evolving Item Build Strip** | Yes | Yes | Yes | **Safe** (LoLTheory precedent) — update quietly in place as augments/items change; never auto-click shop. |
| **Round 2–4 Augment Synergy Badges & Warnings** | Yes | Yes | Yes | **Safe** — frame as build compatibility (`Combos with Heartsteel`, `Unlocks AP Drain`), never `"CLICK THIS CARD"`. |
| **`Available` / `Unavailable` Champion Filter** | Yes | Yes | Yes | **Safe** — objective game-mechanic pool filtering. |
| **Player's *Own* Personal Win Rates & History** | N/A | No | Yes | **Safe** — Riot encourages post-game personal stats reflection. |
| **Global Empirical `Win Rate %` / `WR Diff`** | **Avoid** | **No** | **Avoid** | **High rejection risk** in modes where Riot blocks `match-v5` (Riot reviews companion websites sharing the app's brand/domain too). |
| **Reactive Toast Alerts on Enemy Purchases/Spikes** | **N/A** | **No** | **No** | **Forbidden** — violates Riot's "no live tactical callouts / power-spike alerts" rule. |
