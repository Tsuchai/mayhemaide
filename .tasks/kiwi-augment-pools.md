# Task: ARAM: Mayhem (`KIWI`) Augment Pool & Per-Champion Eligibility Pipeline

- **Classification:** Level 3 (Cross-cutting data pipeline overhaul + Rust/UI availability fail-safe)
- **Status:** `building`

---

## Key CommunityDragon Discovery

While inspecting CommunityDragon, we found Riot's actual ARAM: Mayhem (`KIWI`) game-engine files (replacing the Arena `cdragon/arena/en_us.json` feed currently used in `scripts/sync-data.mjs`, which missed 146 Mayhem augments and included ~128 Arena-only augments):

1. **`game/maps/modespecificdata/kiwi.bin.json` + `augment-lists.json` (`modeName: "KIWI"`):**
   - Exact **243 Mayhem `AugmentData` entries** (`241` with `Enabled !== false`; `SnapBack` and `Quest_Sneakerhead` are disabled).
   - Built-in **`mAugmentTags` eligibility bitmask** on `AugmentData` (`0x8` Mana, `0x10` Immobilize/Hard CC, `0x20` Dash/Blink/Stealth, `0x40` Summoner Spell, `0x80` Long-Range/Poke, `0x100` Ranged, `0x200` Melee/Close-Range, `0x400` Active Ultimate, `0x800` Heal/Shield, `0x1000` Ally Heal/Shield), plus `IsAbilityAugment` and `RootSpell` `DataValues`.
   - Also available on `raw.communitydragon.org/pbe/...` (`--pbe` flag support) to preview big seasonal patches 1–2 weeks early.
2. **`game/en_us/data/menu/en_us/lol.stringtable.json`:**
   - Official `kiwi_*` Mayhem descriptions/tooltips (e.g., Mayhem death/cooldown wording instead of Arena round-based wording).
3. **`game/data/characters/<champ>/<champ>.bin.json`:**
   - Official per-spell `mSpellTags` (`Trait_ImmobilizingCCSpell`, `PositiveEffect_MoveBlock`, `Trait_ActiveHeal`, `PositiveEffect_Boon`, `Trait_Ultimate`, missiles/summons, etc.) to automatically derive baseline champion capabilities across all ~170+ champions.

---

## Implementation Plan

### 1. Upgrade `scripts/sync-data.mjs` to True `KIWI` Pipeline + Capability Extraction
- Add `--pbe` flag support alongside `--offline` and `--no-icons` so major patches can be synced ahead of release.
- Fetch and cache (`data/raw/`):
  - `kiwi.bin.json` + `augment-lists.json` (`KIWI` mode filter, skipping `Enabled === false`)
  - `lol.stringtable.json` (resolving `NameTra` / `DescriptionTra` / `AugmentTooltipTra` + `RootSpell` `@Var@` values into clean summaries)
  - Per-champion `characters/<champ>/<champ>.bin.json` spell tags (`mSpellTags` + spell missile/pet inspection) merged with DDragon `champion.json`.
- Map Riot's `mAugmentTags` bitmask + tooltip capability patterns into `required_capabilities` / `excluded_capabilities` on each augment, merged with `data/curated/augments.json`.
- Download `.tex` -> `.png` icons from CommunityDragon (`assets/icons/augments/`).

### 2. Populate Curated Champion & Augment Rules (`data/curated/`)
- **`data/curated/champions.json`:** Add curated capability overrides for edge-case champions where raw DDragon/spell tags mislead (e.g., Kayle's level-1 `175` range vs. ranged classification, form-swappers Jayce/Nidalee/Elise/Gnar, Udyr's ultimate stance, summoners Annie/Zyra/Heimerdinger/Malzahar/Yorick/Azir/Ivern/Shaco/Naafiri, ally shielders/healers).
- **`data/curated/augments.json`:** Add curated capability gates and `excludedChampions` / `allowedChampions` overrides for augments whose eligibility isn't fully captured by `mAugmentTags` alone (e.g., *Minionmancer*, *Back to Basics*, *Ethereal Weapon*, specific `IsAbilityAugment` spell hooks, etc.).

### 3. Rust Core Verification & Learned-Observation Hook (`crates/mayhem-core/`)
- Keep `is_augment_available()` pure and deterministic in `crates/mayhem-core/src/engine.rs`, and add support for an optional `observed_augments` allowlist on `ChampionStats` (or runtime merge) so any augment seen live in-game (`picks > 0` or offered via GEP) always overrides a static false-negative (`available = true`), even before `games >= 100`.
- Add unit tests in `crates/mayhem-core/src/engine.rs` verifying:
  - Active bundle contains the `KIWI` Mayhem pool (excluding Arena-only augments and `Enabled: false` entries).
  - Kayle filters out melee-only, immobilize-only (*Courage of the Colossus*, *Cruelty*, *Slap Around*), and summon-only augments while keeping ranged, mana, heal/ally-buff, and on-hit/AP augments (~110–130 valid pool range).
  - Manaless champions (Garen) exclude mana augments; immobile mages (Brand) exclude dash augments; positive empirical observation (`picks >= 1`) overrides a static capability exclusion.

### 4. Overlay Quick-Search Fail-Safe (`src/renderer/overlay/main.ts`)
- Default HUD view (empty search): keep `availabilityFilter: 'Available'` so only valid augments for the active champion appear.
- Active Quick-Search (`searchQuery` non-empty): pass `availabilityFilter: 'All'` and append a subtle `(Unavail)` marker when `item.available === false`, ensuring patch-day surprises offered on screen can always be searched and graded mid-game.
- Update `.gitignore` to ignore `.tasks/`.

---

## Files Affected
- `scripts/sync-data.mjs`
- `data/curated/champions.json`
- `data/curated/augments.json`
- `data/bundle.json`
- `crates/mayhem-core/src/engine.rs`
- `src/renderer/overlay/main.ts`
- `package.json` (add `sync:data:pbe` convenience script)
- `.gitignore`

## Risks & Mitigations
- **Download size / speed during `npm run sync:data`:** Fetching ~170 champion `.bin.json` files runs once with bounded concurrency (`16`) and caches compact extracted traits into `data/raw/champion-capabilities.json` so `--offline` builds stay instant.
- **Riot server-side edge cases (~5–10% of pairs):** Mitigated by the Overlay Quick-Search `AvailabilityFilter::All` fail-safe and positive-observation override (`picks >= 1` -> `available = true`).
