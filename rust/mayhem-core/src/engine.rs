use crate::models::{
    AugmentDefinition, AugmentRecommendation, AugmentTier, AvailabilityFilter, ChampionBuild,
    ChampionProfile, ItemDefinition, LiveMatchSnapshot,
};
use serde::Deserialize;
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

const BUNDLE_JSON: &str = include_str!("../../../data/bundle.json");
const MIN_GAMES_FOR_WINRATE: u32 = 100;

#[derive(Debug, Clone, Deserialize)]
struct DataBundle {
    champions: Vec<ChampionProfile>,
    augments: Vec<BundleAugment>,
    #[serde(default)]
    items: Vec<ItemDefinition>,
    #[serde(default)]
    builds: HashMap<String, CuratedBuild>,
    #[serde(default)]
    empirical_builds: HashMap<String, CuratedBuild>,
    #[serde(default)]
    overrides: Vec<AugmentOverride>,
    #[serde(default)]
    stats: HashMap<String, ChampionStats>,
}

#[derive(Debug, Clone, Default, Deserialize)]
struct CuratedBuild {
    #[serde(default)]
    boots: Option<String>,
    #[serde(default)]
    core: Vec<String>,
    #[serde(default)]
    situational: Vec<String>,
    #[serde(default)]
    note: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
struct ChampionStats {
    #[serde(default)]
    games: u32,
    #[serde(default)]
    wins: u32,
    #[serde(default)]
    augments: HashMap<String, AugmentStats>,
    /// Augment IDs positively observed in-game (e.g., offered via GEP or picked in a lobby),
    /// which immediately override static capability exclusions even when `games < 100`.
    #[serde(default)]
    observed_augments: Vec<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
struct AugmentStats {
    picks: u32,
    wins: u32,
}

#[derive(Debug, Clone, Deserialize)]
struct BundleAugment {
    id: String,
    name: String,
    tier: AugmentTier,
    #[serde(default)]
    icon: String,
    summary: String,
    #[serde(default)]
    base_power: Option<f64>,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    requires: Vec<String>,
    #[serde(default)]
    required_capabilities: Vec<String>,
    #[serde(default)]
    required_any_capabilities: Vec<String>,
    #[serde(default)]
    excluded_capabilities: Vec<String>,
    #[serde(default)]
    allowed_champions: Vec<String>,
    #[serde(default)]
    excluded_champions: Vec<String>,
    #[serde(default)]
    explicitly_disabled: bool,
    #[serde(default)]
    is_event: bool,
    #[serde(default)]
    warnings: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct AugmentOverride {
    champion_id: String,
    augment_id: String,
    score_delta: f64,
    #[serde(default)]
    note: String,
}

fn embedded_bundle() -> &'static DataBundle {
    static BUNDLE: OnceLock<DataBundle> = OnceLock::new();
    BUNDLE.get_or_init(|| {
        serde_json::from_str(BUNDLE_JSON).expect("data/bundle.json should be valid JSON")
    })
}

/// In debug builds on native targets, prefer `data/bundle.json` on disk for instant
/// curated-data iteration, falling back to the compile-time embedded bundle if missing or invalid.
fn load_bundle() -> Cow<'static, DataBundle> {
    if cfg!(all(debug_assertions, not(target_arch = "wasm32"))) {
        for candidate in ["data/bundle.json", "../data/bundle.json"] {
            if let Ok(raw) = std::fs::read_to_string(candidate) {
                if let Ok(parsed) = serde_json::from_str::<DataBundle>(&raw) {
                    return Cow::Owned(parsed);
                }
            }
        }
    }
    Cow::Borrowed(embedded_bundle())
}

/// Minimal subset of Riot's `https://127.0.0.1:2999/liveclientdata/allgamedata` payload.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawAllGameData {
    active_player: Option<RawActivePlayer>,
    all_players: Option<Vec<RawPlayer>>,
    game_data: Option<RawGameData>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawActivePlayer {
    summoner_name: Option<String>,
    riot_id: Option<String>,
    current_gold: Option<f64>,
    level: Option<u32>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawPlayer {
    summoner_name: Option<String>,
    riot_id: Option<String>,
    champion_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawGameData {
    game_mode: Option<String>,
    game_time: Option<f64>,
}

/// Return all augments from the compiled data bundle.
pub fn starter_augments() -> Vec<AugmentDefinition> {
    load_bundle()
        .augments
        .iter()
        .map(|aug| AugmentDefinition {
            id: aug.id.clone(),
            name: aug.name.clone(),
            tier: aug.tier,
            icon: aug.icon.clone(),
            summary: aug.summary.clone(),
            tags: aug.tags.clone(),
            warnings: aug.warnings.clone(),
        })
        .collect()
}

/// Return all champion profiles from the compiled data bundle.
pub fn starter_champions() -> Vec<ChampionProfile> {
    load_bundle().champions.clone()
}

/// Filter a slice of items by optional search query, tag, and completed-only flag.
pub fn filter_items(
    items: &[ItemDefinition],
    search_query: Option<&str>,
    tag_filter: Option<&str>,
    completed_only: bool,
) -> Vec<ItemDefinition> {
    let query_norm = search_query
        .map(str::trim)
        .filter(|q| !q.is_empty())
        .map(normalize);
    let tag_norm = tag_filter
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(|t| t.to_ascii_lowercase());

    items
        .iter()
        .filter(|item| {
            if completed_only && !item.is_completed {
                return false;
            }
            if let Some(ref tag) = tag_norm {
                if !item.tags.iter().any(|t| t.eq_ignore_ascii_case(tag)) {
                    return false;
                }
            }
            if let Some(ref q) = query_norm {
                let name_matches = normalize(&item.name).contains(q);
                let id_matches = normalize(&item.id) == *q;
                let summary_matches = normalize(&item.summary).contains(q);
                let tag_matches = item.tags.iter().any(|t| normalize(t).contains(q));
                if !(name_matches || id_matches || summary_matches || tag_matches) {
                    return false;
                }
            }
            true
        })
        .cloned()
        .collect()
}

/// Return ARAM: Mayhem items from the compiled data bundle, with optional filtering.
pub fn list_items(
    search_query: Option<&str>,
    tag_filter: Option<&str>,
    completed_only: bool,
) -> Vec<ItemDefinition> {
    let bundle = load_bundle();
    filter_items(&bundle.items, search_query, tag_filter, completed_only)
}

/// Look up a single ARAM: Mayhem item by its ID (e.g. "3089").
pub fn get_item_by_id(item_id: &str) -> Option<ItemDefinition> {
    let trimmed = item_id.trim();
    if trimmed.is_empty() {
        return None;
    }
    load_bundle()
        .items
        .iter()
        .find(|item| item.id.eq_ignore_ascii_case(trimmed))
        .cloned()
}

fn is_primary_role_tag(tag: &str) -> bool {
    matches!(
        tag,
        "ap" | "ad"
            | "crit"
            | "on-hit"
            | "attack-speed"
            | "tank"
            | "heal-shield"
            | "burn"
            | "lethality"
    )
}

fn score_boots_for_champion(item: &ItemDefinition, champ: Option<&ChampionProfile>) -> f64 {
    let mut score = 0.0;
    let Some(c) = champ else {
        // Fallback: Ionian Boots / Mercury's Treads are broadly useful.
        if item.tags.iter().any(|t| t == "ability-haste") {
            score += 12.0;
        }
        return score;
    };

    let prefers = |tag: &str| c.preferred_tags.iter().any(|t| t.eq_ignore_ascii_case(tag));
    let avoids = |tag: &str| {
        c.anti_synergy_tags
            .iter()
            .any(|t| t.eq_ignore_ascii_case(tag))
    };

    for tag in &item.tags {
        if tag == "boots" {
            continue;
        }
        if prefers(tag) {
            score += 20.0;
        }
        if avoids(tag) {
            score -= 25.0;
        }
    }

    // Archetype-specific boot affinities.
    if (prefers("ap") || prefers("burn")) && item.tags.iter().any(|t| t == "magic-pen") {
        score += 28.0;
    }
    if (prefers("attack-speed") || prefers("crit") || prefers("on-hit"))
        && item.tags.iter().any(|t| t == "attack-speed")
    {
        score += 28.0;
    }
    if (prefers("heal-shield") || prefers("support") || prefers("ability-haste"))
        && item.tags.iter().any(|t| t == "ability-haste")
    {
        score += 20.0;
    }
    if (prefers("tank") || prefers("cc") || prefers("bruiser"))
        && item.tags.iter().any(|t| t == "tenacity" || t == "tank")
    {
        score += 22.0;
    }

    score
}

fn score_item_for_champion(item: &ItemDefinition, champ: Option<&ChampionProfile>) -> f64 {
    let mut score = 0.0;

    if item.gold_total >= 2200 && item.gold_total <= 3600 {
        score += 4.0;
    }

    let Some(c) = champ else {
        return score;
    };

    let prefers = |tag: &str| c.preferred_tags.iter().any(|t| t.eq_ignore_ascii_case(tag));
    let avoids = |tag: &str| {
        c.anti_synergy_tags
            .iter()
            .any(|t| t.eq_ignore_ascii_case(tag))
    };

    for tag in &item.tags {
        if prefers(tag) {
            score += if is_primary_role_tag(tag) { 24.0 } else { 14.0 };
        }
        if avoids(tag) {
            score -= 26.0;
        }
    }

    let prefers_ap = prefers("ap") || prefers("burn");
    let prefers_ad = prefers("ad") || prefers("crit") || prefers("lethality") || prefers("on-hit");
    let item_has = |tag: &str| item.tags.iter().any(|t| t.eq_ignore_ascii_case(tag));

    if prefers_ap && !prefers_ad {
        if item_has("ad") || item_has("crit") || item_has("lethality") {
            score -= 22.0;
        }
        if item_has("magic-pen") {
            score += 12.0;
        }
    }

    if prefers_ad && !prefers_ap {
        if item_has("ap") || item_has("magic-pen") {
            score -= 22.0;
        }
        if item_has("armor-pen") {
            score += 10.0;
        }
    }

    if (prefers("heal-shield") || prefers("support")) && item_has("heal-shield") {
        score += 14.0;
    }

    score
}

/// Recommend a generic ARAM: Mayhem build (boots + 5 core + 3 situational) for a champion.
/// Uses `data/curated/builds.json` overrides when present, otherwise auto-scores from tags.
pub fn recommend_build_for_champion(champion_name: &str) -> ChampionBuild {
    let bundle = load_bundle();
    let champ_key = normalize(champion_name);
    let champ = bundle
        .champions
        .iter()
        .find(|c| normalize(&c.id) == champ_key || normalize(&c.name) == champ_key);

    let champion_id = champ
        .map(|c| c.id.clone())
        .unwrap_or_else(|| champ_key.clone());
    let champion_display = champ
        .map(|c| c.name.clone())
        .unwrap_or_else(|| champion_name.trim().to_string());

    let item_by_id: HashMap<&str, &ItemDefinition> = bundle
        .items
        .iter()
        .map(|item| (item.id.as_str(), item))
        .collect();

    let best_auto_boots = || -> Option<ItemDefinition> {
        let mut boot_candidates: Vec<(&ItemDefinition, f64)> = bundle
            .items
            .iter()
            .filter(|item| {
                item.is_boots && item.is_completed && item.purchasable && item.gold_total >= 900
            })
            .map(|item| (item, score_boots_for_champion(item, champ)))
            .collect();

        boot_candidates.sort_by(|a, b| {
            b.1.total_cmp(&a.1)
                .then_with(|| b.0.gold_total.cmp(&a.0.gold_total))
                .then_with(|| a.0.name.cmp(&b.0.name))
        });
        boot_candidates.first().map(|(item, _)| (*item).clone())
    };

    let resolve_precomputed =
        |entry: &CuratedBuild, is_curated: bool, source: &str| -> ChampionBuild {
            let boots = entry
                .boots
                .as_deref()
                .and_then(|id| item_by_id.get(id).copied().cloned())
                .or_else(|| if is_curated { None } else { best_auto_boots() });
            let core: Vec<ItemDefinition> = entry
                .core
                .iter()
                .filter_map(|id| item_by_id.get(id.as_str()).copied().cloned())
                .take(5)
                .collect();
            let situational: Vec<ItemDefinition> = entry
                .situational
                .iter()
                .filter_map(|id| item_by_id.get(id.as_str()).copied().cloned())
                .take(3)
                .collect();
            let total_gold = boots.as_ref().map_or(0, |b| b.gold_total)
                + core.iter().map(|i| i.gold_total).sum::<u32>();

            ChampionBuild {
                champion_id: champion_id.clone(),
                champion_name: champion_display.clone(),
                is_curated,
                source: source.to_string(),
                boots,
                core,
                situational,
                total_gold,
                note: entry.note.clone(),
            }
        };

    // 1. Check curated override first.
    if let Some((_, curated)) = bundle
        .builds
        .iter()
        .find(|(k, _)| normalize(k) == normalize(&champion_id))
    {
        return resolve_precomputed(curated, true, "curated");
    }

    // 2. Check empirical match-data build path (ordered 1->2->3 core + 4->5 + situational).
    if let Some((_, empirical)) = bundle
        .empirical_builds
        .iter()
        .find(|(k, _)| normalize(k) == normalize(&champion_id))
    {
        return resolve_precomputed(empirical, false, "empirical");
    }

    // 2. Auto-generate generic build from champion & item tags.
    let mut boot_candidates: Vec<(&ItemDefinition, f64)> = bundle
        .items
        .iter()
        .filter(|item| {
            item.is_boots && item.is_completed && item.purchasable && item.gold_total >= 900
        })
        .map(|item| (item, score_boots_for_champion(item, champ)))
        .collect();

    boot_candidates.sort_by(|a, b| {
        b.1.total_cmp(&a.1)
            .then_with(|| b.0.gold_total.cmp(&a.0.gold_total))
            .then_with(|| a.0.name.cmp(&b.0.name))
    });
    let boots = boot_candidates.first().map(|(item, _)| (*item).clone());

    let mut item_candidates: Vec<(&ItemDefinition, f64)> = bundle
        .items
        .iter()
        .filter(|item| {
            item.is_completed
                && !item.is_boots
                && !item.is_starter
                && item.purchasable
                && item.gold_total >= 2000
                && !item
                    .tags
                    .iter()
                    .any(|t| t == "consumable" || t == "trinket")
        })
        .map(|item| (item, score_item_for_champion(item, champ)))
        .collect();

    item_candidates.sort_by(|a, b| {
        b.1.total_cmp(&a.1)
            .then_with(|| b.0.gold_total.cmp(&a.0.gold_total))
            .then_with(|| a.0.name.cmp(&b.0.name))
    });

    let mut seen_names: HashSet<String> = HashSet::new();
    let mut selected: Vec<ItemDefinition> = Vec::with_capacity(8);
    for (item, _) in item_candidates {
        let key = normalize(&item.name);
        if seen_names.insert(key) {
            selected.push(item.clone());
            if selected.len() == 8 {
                break;
            }
        }
    }

    let core: Vec<ItemDefinition> = selected.iter().take(5).cloned().collect();
    let situational: Vec<ItemDefinition> = selected.into_iter().skip(5).take(3).collect();
    let total_gold = boots.as_ref().map_or(0, |b| b.gold_total)
        + core.iter().map(|i| i.gold_total).sum::<u32>();

    ChampionBuild {
        champion_id,
        champion_name: champion_display,
        is_curated: false,
        source: "auto".to_string(),
        boots,
        core,
        situational,
        total_gold,
        note: String::new(),
    }
}

/// Normalize free-form champion or query names for case-insensitive matching.
fn normalize(value: &str) -> String {
    value
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

/// Convert a numeric score into a quick-read composite synergy grade.
fn score_to_grade(score: f64) -> String {
    if score >= 85.0 {
        "S".into()
    } else if score >= 68.0 {
        "A".into()
    } else if score >= 50.0 {
        "B".into()
    } else {
        "C".into()
    }
}

/// Determine whether an augment is available for a given champion using both
/// hard capability/champion rules and empirical match stats (when available).
fn is_augment_available(
    aug: &BundleAugment,
    champ: Option<&ChampionProfile>,
    champ_stats: Option<&ChampionStats>,
) -> bool {
    let aug_key = normalize(&aug.id);

    // Positive in-game observation (`picks >= 1` or explicitly observed via GEP/lobby)
    // proves the augment is rollable on this champion and overrides static exclusions.
    if let Some(stats) = champ_stats {
        let picks = stats.augments.get(&aug.id).map(|a| a.picks).unwrap_or(0);
        if picks > 0
            || stats
                .observed_augments
                .iter()
                .any(|obs| normalize(obs) == aug_key)
        {
            return true;
        }
    }

    if aug.explicitly_disabled {
        return false;
    }

    if let Some(c) = champ {
        let champ_key = normalize(&c.id);

        if !aug.allowed_champions.is_empty()
            && !aug
                .allowed_champions
                .iter()
                .any(|id| normalize(id) == champ_key)
        {
            return false;
        }

        if aug
            .excluded_champions
            .iter()
            .any(|id| normalize(id) == champ_key)
        {
            return false;
        }

        for req in &aug.required_capabilities {
            if !c.capabilities.iter().any(|cap| normalize(cap) == normalize(req)) {
                return false;
            }
        }

        if !aug.required_any_capabilities.is_empty()
            && !aug.required_any_capabilities.iter().any(|req| {
                c.capabilities
                    .iter()
                    .any(|cap| normalize(cap) == normalize(req))
            })
        {
            return false;
        }

        for exc in &aug.excluded_capabilities {
            if c.capabilities.iter().any(|cap| normalize(cap) == normalize(exc)) {
                return false;
            }
        }
    }

    // If we have enough empirical match data for this champion, augments with
    // zero observed picks are treated as unavailable/disabled for this champion.
    if let Some(stats) = champ_stats {
        if stats.games >= MIN_GAMES_FOR_WINRATE {
            let picks = stats.augments.get(&aug.id).map(|a| a.picks).unwrap_or(0);
            if picks == 0 {
                return false;
            }
        }
    }

    true
}

/// Score and filter augments for a given champion and optional search/tier/availability filter.
pub fn score_augments_for_champion(
    champion_name: &str,
    search_query: Option<&str>,
    tier_filter: Option<AugmentTier>,
    already_picked_tags: &[String],
    availability_filter: AvailabilityFilter,
) -> Vec<AugmentRecommendation> {
    let bundle = load_bundle();
    let target = normalize(champion_name);
    let profile = bundle
        .champions
        .iter()
        .find(|c| normalize(&c.id) == target || normalize(&c.name) == target);

    let champ_stats = profile
        .and_then(|c| bundle.stats.get(&c.id))
        .or_else(|| {
            bundle
                .stats
                .iter()
                .find(|(k, _)| normalize(k) == target)
                .map(|(_, v)| v)
        });

    let query = search_query.map(normalize).unwrap_or_default();

    let mut results: Vec<AugmentRecommendation> = bundle
        .augments
        .iter()
        .filter(|aug| tier_filter.as_ref().is_none_or(|t| *t == aug.tier))
        .filter(|aug| {
            if query.is_empty() {
                return true;
            }
            normalize(&aug.name).contains(&query)
                || aug.tags.iter().any(|t| normalize(t).contains(&query))
        })
        .filter_map(|aug| {
            let available = is_augment_available(aug, profile, champ_stats);
            let matches_availability = match availability_filter {
                AvailabilityFilter::Available => !aug.is_event && available,
                AvailabilityFilter::Unavailable => !aug.is_event && !available,
                AvailabilityFilter::Event => aug.is_event,
                AvailabilityFilter::All => true,
            };
            if !matches_availability {
                return None;
            }

            let mut score: f64 = aug.base_power.unwrap_or(match aug.tier {
                AugmentTier::Prismatic => 55.0,
                AugmentTier::Gold => 48.0,
                AugmentTier::Silver => 42.0,
            });

            let mut matched_tags = Vec::new();
            let mut warnings = aug.warnings.clone();

            if let Some(champ) = profile {
                for tag in &aug.tags {
                    if champ.preferred_tags.contains(tag) {
                        score += 15.0;
                        matched_tags.push(tag.clone());
                    }
                    if champ.anti_synergy_tags.contains(tag) {
                        score -= 18.0;
                    }
                }

                // Score Pentakill ability-slot empowerments (`heavy`=Q, `power`=W, `thrash`=E, `doom`=R)
                // using the champion's signature spell and slot haste/scaling capabilities.
                let pentakill_slot = match aug.id.as_str() {
                    "heavy" => Some("q"),
                    "power" => Some("w"),
                    "thrash" => Some("e"),
                    "doom" => Some("r"),
                    _ => None,
                };
                if let Some(slot) = pentakill_slot {
                    let has_cap = |target_cap: &str| {
                        champ
                            .capabilities
                            .iter()
                            .any(|c| c.eq_ignore_ascii_case(target_cap))
                    };
                    if has_cap(&format!("sig-{slot}")) {
                        score += 24.0;
                        matched_tags.push("signature-spell".into());
                    }
                    if has_cap(&format!("active-{slot}")) {
                        score += 10.0;
                    }
                    if slot != "r" && !has_cap(&format!("{slot}-haste")) {
                        score -= 25.0;
                        warnings.push(format!(
                            "{} slot is passive or does not benefit from Ability Haste on {}.",
                            slot.to_ascii_uppercase(),
                            champ.name
                        ));
                    }
                    if !available {
                        score -= 30.0;
                    }
                }

                // Penalize augments whose required mechanical hooks the champion lacks.
                for req in &aug.requires {
                    if !champ.preferred_tags.contains(req) {
                        score -= 22.0;
                        warnings.push(format!("Requires `{req}` synergy to get full value."));
                    }
                }

                // Apply curated champion × augment overrides.
                for ov in &bundle.overrides {
                    if normalize(&ov.champion_id) == normalize(&champ.id)
                        && normalize(&ov.augment_id) == normalize(&aug.id)
                    {
                        score += ov.score_delta;
                        if !ov.note.is_empty() {
                            warnings.push(ov.note.clone());
                        }
                    }
                }
            }

            // Reward compounding synergy with tags from already-picked augments.
            for tag in &aug.tags {
                if already_picked_tags.contains(tag) {
                    score += 8.0;
                    if !matched_tags.contains(tag) {
                        matched_tags.push(tag.clone());
                    }
                }
            }

            let (pick_rate, win_rate, win_rate_diff, sample_games) =
                if let Some(stats) = champ_stats {
                    if stats.games > 0 {
                        let aug_stat = stats.augments.get(&aug.id);
                        let picks = aug_stat.map(|a| a.picks).unwrap_or(0);
                        let wins = aug_stat.map(|a| a.wins).unwrap_or(0);
                        let pr = (picks as f64 / stats.games as f64) * 100.0;
                        if picks >= MIN_GAMES_FOR_WINRATE {
                            let champ_wr = (stats.wins as f64 / stats.games as f64) * 100.0;
                            let aug_wr = (wins as f64 / picks as f64) * 100.0;
                            (Some(pr), Some(aug_wr), Some(aug_wr - champ_wr), Some(picks))
                        } else {
                            (Some(pr), None, None, Some(picks))
                        }
                    } else {
                        (None, None, None, None)
                    }
                } else {
                    (None, None, None, None)
                };

            let clamped = score.clamp(0.0, 100.0);
            Some(AugmentRecommendation {
                id: aug.id.clone(),
                name: aug.name.clone(),
                tier: aug.tier,
                icon: aug.icon.clone(),
                summary: aug.summary.clone(),
                score: clamped,
                grade: score_to_grade(clamped),
                tags: aug.tags.clone(),
                matched_tags,
                warnings,
                available,
                is_event: aug.is_event,
                pick_rate,
                win_rate,
                win_rate_diff,
                sample_games,
            })
        })
        .collect();

    let availability_rank = |rec: &AugmentRecommendation| -> u8 {
        if availability_filter != AvailabilityFilter::All {
            return 0;
        }
        if rec.available && !rec.is_event {
            2
        } else if rec.is_event {
            1
        } else {
            0
        }
    };

    results.sort_by(|a, b| {
        availability_rank(b)
            .cmp(&availability_rank(a))
            .then_with(|| {
                b.win_rate
                    .partial_cmp(&a.win_rate)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .then_with(|| {
                b.score
                    .partial_cmp(&a.score)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .then_with(|| a.name.cmp(&b.name))
    });
    results
}

/// Parse Riot's Live Client Data `allgamedata` JSON into a safe, minimal snapshot.
pub fn parse_live_client_data(raw_json: &str) -> Result<LiveMatchSnapshot, String> {
    let parsed: RawAllGameData =
        serde_json::from_str(raw_json).map_err(|e| format!("Invalid Live Client JSON: {e}"))?;

    let active = parsed.active_player;
    let active_name = active
        .as_ref()
        .and_then(|a| a.riot_id.as_deref().or(a.summoner_name.as_deref()));

    let champion_name = parsed
        .all_players
        .as_ref()
        .and_then(|players| {
            active_name.and_then(|target| {
                players.iter().find(|p| {
                    p.riot_id.as_deref() == Some(target)
                        || p.summoner_name.as_deref() == Some(target)
                })
            })
        })
        .and_then(|p| p.champion_name.clone())
        .unwrap_or_default();

    let game_mode = parsed
        .game_data
        .as_ref()
        .and_then(|g| g.game_mode.clone())
        .unwrap_or_else(|| "UNKNOWN".into());

    let mode_upper = game_mode.to_ascii_uppercase();
    let is_mayhem_or_aram = mode_upper.contains("ARAM") || mode_upper.contains("MAYHEM");

    Ok(LiveMatchSnapshot {
        champion_name,
        game_mode,
        is_mayhem_or_aram,
        game_time_seconds: parsed
            .game_data
            .and_then(|g| g.game_time)
            .unwrap_or(0.0),
        current_gold: active.as_ref().and_then(|a| a.current_gold).unwrap_or(0.0),
        level: active.as_ref().and_then(|a| a.level).unwrap_or(1),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn brand_ranks_infernal_conduit_above_deft() {
        let recs = score_augments_for_champion(
            "Brand",
            None,
            None,
            &[],
            AvailabilityFilter::Available,
        );
        assert!(!recs.is_empty());
        assert_eq!(recs[0].id, "infernal-conduit");
        assert!(recs[0].score > recs.last().unwrap().score);
    }

    #[test]
    fn search_query_filters_augments_case_insensitively() {
        let recs = score_augments_for_champion(
            "Ezreal",
            Some("mystic"),
            None,
            &[],
            AvailabilityFilter::Available,
        );
        assert_eq!(recs.len(), 1);
        assert_eq!(recs[0].id, "mystic-punch");
    }

    #[test]
    fn availability_respects_capabilities_and_empirical_stats() {
        let champ = ChampionProfile {
            id: "garen".into(),
            name: "Garen".into(),
            icon: String::new(),
            preferred_tags: vec!["tank".into()],
            anti_synergy_tags: vec![],
            capabilities: vec!["melee".into(), "manaless".into()],
        };

        let mana_aug = BundleAugment {
            id: "mind-to-matter".into(),
            name: "Mind to Matter".into(),
            tier: AugmentTier::Silver,
            icon: String::new(),
            summary: String::new(),
            base_power: None,
            tags: vec![],
            requires: vec![],
            required_capabilities: vec!["mana".into()],
            required_any_capabilities: vec![],
            excluded_capabilities: vec![],
            allowed_champions: vec![],
            excluded_champions: vec![],
            explicitly_disabled: false,
            is_event: false,
            warnings: vec![],
        };
        assert!(!is_augment_available(&mana_aug, Some(&champ), None));

        // Positive observation (`picks >= 1` or `observed_augments`) overrides static exclusions.
        let mut positive_picks = HashMap::new();
        positive_picks.insert("mind-to-matter".into(), AugmentStats { picks: 1, wins: 1 });
        let observed_by_pick = ChampionStats {
            games: 5,
            wins: 3,
            augments: positive_picks,
            observed_augments: vec![],
        };
        assert!(is_augment_available(
            &mana_aug,
            Some(&champ),
            Some(&observed_by_pick)
        ));

        let observed_by_gep = ChampionStats {
            games: 0,
            wins: 0,
            augments: HashMap::new(),
            observed_augments: vec!["mind-to-matter".into()],
        };
        assert!(is_augment_available(
            &mana_aug,
            Some(&champ),
            Some(&observed_by_gep)
        ));

        // `required_any_capabilities` matches if the champion holds at least one listed capability.
        let mobility_aug = BundleAugment {
            id: "shadow-runner".into(),
            name: "Shadow Runner".into(),
            tier: AugmentTier::Silver,
            icon: String::new(),
            summary: String::new(),
            base_power: None,
            tags: vec![],
            requires: vec![],
            required_capabilities: vec![],
            required_any_capabilities: vec!["dash".into(), "stealth".into()],
            excluded_capabilities: vec![],
            allowed_champions: vec![],
            excluded_champions: vec![],
            explicitly_disabled: false,
            is_event: false,
            warnings: vec![],
        };
        assert!(!is_augment_available(&mobility_aug, Some(&champ), None));
        let mut stealth_champ = champ.clone();
        stealth_champ.capabilities.push("stealth".into());
        assert!(is_augment_available(
            &mobility_aug,
            Some(&stealth_champ),
            None
        ));

        let general_aug = BundleAugment {
            id: "deft".into(),
            name: "Deft".into(),
            tier: AugmentTier::Silver,
            icon: String::new(),
            summary: String::new(),
            base_power: None,
            tags: vec![],
            requires: vec![],
            required_capabilities: vec![],
            required_any_capabilities: vec![],
            excluded_capabilities: vec![],
            allowed_champions: vec![],
            excluded_champions: vec![],
            explicitly_disabled: false,
            is_event: false,
            warnings: vec![],
        };
        let mut aug_stats = HashMap::new();
        aug_stats.insert("deft".into(), AugmentStats { picks: 0, wins: 0 });
        let stats = ChampionStats {
            games: 500,
            wins: 250,
            augments: aug_stats,
            observed_augments: vec![],
        };
        assert!(!is_augment_available(&general_aug, Some(&champ), Some(&stats)));
    }

    #[test]
    fn bundle_uses_kiwi_mayhem_pool_and_filters_per_champion() {
        let all_augs = starter_augments();
        assert!(
            all_augs.len() >= 220,
            "expected KIWI ARAM: Mayhem pool (>= 220 augments), got {}",
            all_augs.len()
        );
        let has_aug = |id: &str| all_augs.iter().any(|a| a.id == id);
        assert!(has_aug("protein-shake"), "expected Mayhem augment protein-shake");
        assert!(has_aug("get-excited"), "expected Mayhem augment get-excited");
        assert!(!has_aug("warmup-routine"), "Arena-only warmup-routine should be excluded");
        assert!(!has_aug("snapback"), "disabled SnapBack should be excluded");
        assert!(!has_aug("sneakerhead"), "disabled Sneakerhead should be excluded");

        let kayle_all = score_augments_for_champion(
            "Kayle",
            None,
            None,
            &[],
            AvailabilityFilter::All,
        );
        let kayle_avail = score_augments_for_champion(
            "Kayle",
            None,
            None,
            &[],
            AvailabilityFilter::Available,
        );
        let kayle_unavail = score_augments_for_champion(
            "Kayle",
            None,
            None,
            &[],
            AvailabilityFilter::Unavailable,
        );
        let kayle_events = score_augments_for_champion(
            "Kayle",
            None,
            None,
            &[],
            AvailabilityFilter::Event,
        );
        assert_eq!(
            kayle_avail.len() + kayle_unavail.len() + kayle_events.len(),
            kayle_all.len()
        );
        assert!(
            (115..=125).contains(&kayle_avail.len()),
            "expected Kayle available pool to match live Patch 16.23 (~116..=120 augments), got {} / {}",
            kayle_avail.len(),
            kayle_all.len()
        );

        let kayle_has = |id: &str| kayle_avail.iter().any(|a| a.id == id);
        assert!(kayle_has("dual-wield"), "Kayle should have dual-wield available");
        assert!(kayle_has("ominous-pact"), "Kayle should have ominous-pact available");
        assert!(kayle_has("scopier-weapons"), "Kayle should have scopier-weapons available");
        assert!(kayle_has("mystic-punch"), "Kayle should have mystic-punch available");
        assert!(kayle_has("marksmage"), "Kayle should have marksmage available");
        assert!(kayle_has("pursuit-of-power"), "Kayle has pursuit-of-power in live Mayhem");
        assert!(kayle_has("final-form"), "Kayle has final-form in live Mayhem");
        assert!(kayle_has("skilled-sniper"), "Kayle has skilled-sniper in live Mayhem");
        assert!(
            !kayle_has("blunt-force"),
            "Riot server excludes blunt-force on Kayle"
        );
        assert!(
            !kayle_has("it-s-critical"),
            "Riot server excludes it-s-critical on Kayle"
        );
        assert!(
            !kayle_has("tank-engine"),
            "Riot server excludes tank-engine on Kayle"
        );
        assert!(
            !kayle_has("all-for-you"),
            "Kayle is excluded from Support-gated all-for-you"
        );
        assert!(
            !kayle_has("steel-your-heart"),
            "Kayle is excluded from frontline-gated steel-your-heart"
        );
        assert!(
            !kayle_has("courage-of-the-colossus"),
            "Kayle lacks hard CC -> courage-of-the-colossus should be unavailable"
        );
        assert!(
            !kayle_has("king-me"),
            "Hotfix-disabled king-me should be unavailable"
        );
        assert!(
            !kayle_has("cruelty"),
            "Kayle lacks hard CC -> cruelty should be unavailable"
        );
        assert!(
            !kayle_has("dashing"),
            "Kayle lacks a dash/blink -> dashing should be unavailable"
        );
        assert!(
            !kayle_has("minionmancer"),
            "Kayle lacks pets/summons -> minionmancer should be unavailable"
        );

        let garen_avail = score_augments_for_champion(
            "Garen",
            None,
            None,
            &[],
            AvailabilityFilter::Available,
        );
        let garen_has = |id: &str| garen_avail.iter().any(|a| a.id == id);
        assert!(!garen_has("mind-to-matter"), "manaless Garen should exclude mind-to-matter");
        assert!(!garen_has("overflow"), "manaless Garen should exclude overflow");
        assert!(!garen_has("draw-your-sword"), "melee Garen should exclude draw-your-sword");

        let brand_avail = score_augments_for_champion(
            "Brand",
            None,
            None,
            &[],
            AvailabilityFilter::Available,
        );
        let brand_has = |id: &str| brand_avail.iter().any(|a| a.id == id);
        assert!(
            brand_has("courage-of-the-colossus"),
            "Brand Q stuns -> courage-of-the-colossus should be available"
        );
        assert!(!brand_has("dashing"), "immobile Brand should exclude dashing");
    }

    #[test]
    fn event_filter_scores_pentakill_without_cluttering_standard_pool() {
        let kayle_avail = score_augments_for_champion(
            "Kayle",
            None,
            None,
            &[],
            AvailabilityFilter::Available,
        );
        assert!(
            !kayle_avail.iter().any(|a| a.id == "thrash" || a.id == "heavy"),
            "event augments must not clutter the standard Available pool"
        );

        let kayle_events = score_augments_for_champion(
            "Kayle",
            None,
            None,
            &[],
            AvailabilityFilter::Event,
        );
        assert_eq!(
            kayle_events.len(),
            4,
            "expected 4 Pentakill event augments (HEAVY/POWER/THRASH/DOOM), got {}",
            kayle_events.len()
        );

        let thrash = kayle_events.iter().find(|a| a.id == "thrash").expect("THRASH (E) present");
        let heavy = kayle_events.iter().find(|a| a.id == "heavy").expect("HEAVY (Q) present");
        assert!(
            thrash.score > heavy.score,
            "Kayle signature E (THRASH={}) should outscore Q (HEAVY={})",
            thrash.score,
            heavy.score
        );

        let yasuo_events = score_augments_for_champion(
            "Yasuo",
            None,
            None,
            &[],
            AvailabilityFilter::Event,
        );
        let yasuo_q = yasuo_events.iter().find(|a| a.id == "heavy").expect("HEAVY (Q) present");
        assert!(
            yasuo_q
                .warnings
                .iter()
                .any(|w| w.contains("Ability Haste")),
            "Yasuo Q should warn that Q does not benefit from Ability Haste"
        );
    }

    #[test]
    fn parses_live_client_snapshot_safely() {
        let sample = r#"{
            "activePlayer": {
                "riotId": "Player#NA1",
                "currentGold": 1450.5,
                "level": 6
            },
            "allPlayers": [
                { "riotId": "Player#NA1", "championName": "Brand" }
            ],
            "gameData": {
                "gameMode": "ARAM",
                "gameTime": 312.4
            }
        }"#;

        let snapshot = parse_live_client_data(sample).expect("sample json should parse");
        assert_eq!(snapshot.champion_name, "Brand");
        assert!(snapshot.is_mayhem_or_aram);
        assert_eq!(snapshot.level, 6);
    }

    #[test]
    fn filters_items_by_query_tag_and_completed() {
        let items = vec![
            ItemDefinition {
                id: "3089".into(),
                name: "Rabadon's Deathcap".into(),
                icon: "items/3089.png".into(),
                summary: "Massively increases Ability Power.".into(),
                gold_total: 3600,
                gold_base: 1100,
                purchasable: true,
                depth: 2,
                tags: vec!["ap".into(), "spell-damage".into()],
                from_items: vec!["1058".into(), "1058".into()],
                into_items: vec![],
                is_completed: true,
                is_boots: false,
                is_starter: false,
            },
            ItemDefinition {
                id: "1058".into(),
                name: "Needlessly Large Rod".into(),
                icon: "items/1058.png".into(),
                summary: "Grants Ability Power.".into(),
                gold_total: 1200,
                gold_base: 1200,
                purchasable: true,
                depth: 1,
                tags: vec!["ap".into()],
                from_items: vec![],
                into_items: vec!["3089".into()],
                is_completed: false,
                is_boots: false,
                is_starter: false,
            },
            ItemDefinition {
                id: "3006".into(),
                name: "Berserker's Greaves".into(),
                icon: "items/3006.png".into(),
                summary: "Enhances Movement Speed and Attack Speed.".into(),
                gold_total: 1100,
                gold_base: 500,
                purchasable: true,
                depth: 2,
                tags: vec!["attack-speed".into(), "boots".into()],
                from_items: vec!["1001".into(), "1042".into()],
                into_items: vec![],
                is_completed: true,
                is_boots: true,
                is_starter: false,
            },
        ];

        let completed = filter_items(&items, None, None, true);
        assert_eq!(completed.len(), 2);
        assert!(completed.iter().all(|i| i.is_completed));

        let ap_items = filter_items(&items, None, Some("ap"), false);
        assert_eq!(ap_items.len(), 2);

        let deathcap = filter_items(&items, Some("rabadon"), None, false);
        assert_eq!(deathcap.len(), 1);
        assert_eq!(deathcap[0].id, "3089");

        let by_id = filter_items(&items, Some("3006"), None, false);
        assert_eq!(by_id.len(), 1);
        assert!(by_id[0].is_boots);
    }

    #[test]
    fn bundle_contains_aram_items_after_sync() {
        let items = list_items(None, None, false);
        assert!(
            !items.is_empty(),
            "expected ARAM: Mayhem items to be present in data/bundle.json"
        );
        assert!(
            !items.iter().any(|i| i.id.len() >= 6 && i.id.starts_with("77")),
            "expected duplicate 77xxxx mode-variant items to be excluded"
        );
        let boots = list_items(None, Some("boots"), false);
        assert!(!boots.is_empty(), "expected boots items in ARAM item pool");
        let first_id = items[0].id.clone();
        assert_eq!(
            get_item_by_id(&first_id).map(|i| i.id),
            Some(first_id),
            "get_item_by_id should find existing item"
        );
        assert!(get_item_by_id("nonexistent-item-999999").is_none());
    }

    #[test]
    fn recommends_generic_build_for_champions() {
        let brand = recommend_build_for_champion("Brand");
        assert!(brand.boots.is_some(), "Brand should have recommended boots");
        assert_eq!(brand.core.len(), 5, "Brand should have 5 core items");
        assert_eq!(
            brand.situational.len(),
            3,
            "Brand should have 3 situational items"
        );
        assert!(brand.total_gold > 10_000);
        assert!(
            brand
                .core
                .iter()
                .all(|item| item.tags.iter().any(|t| t == "ap" || t == "burn" || t == "magic-pen")),
            "Brand core items should be AP/burn/magic-pen oriented"
        );

        let jinx = recommend_build_for_champion("Jinx");
        assert!(jinx.boots.is_some());
        assert_eq!(jinx.core.len(), 5);
        assert!(
            jinx.core.iter().any(|item| item
                .tags
                .iter()
                .any(|t| t == "crit" || t == "attack-speed" || t == "ad")),
            "Jinx core items should be AD/crit/attack-speed oriented"
        );

        let unknown = recommend_build_for_champion("UnknownChampXYZ");
        assert_eq!(unknown.core.len(), 5);
        assert_eq!(unknown.situational.len(), 3);
    }

    #[test]
    fn bundle_item_summaries_are_accurate_and_formatted_multiline() {
        let cryptbloom = get_item_by_id("3137").expect("Cryptbloom (3137) should exist in bundle");
        assert!(
            !cryptbloom.summary.contains("remove all debuffs"),
            "Cryptbloom must not use stale Dervish Blade plaintext: {}",
            cryptbloom.summary
        );
        let crypt_lines: Vec<&str> = cryptbloom.summary.lines().collect();
        assert!(
            crypt_lines.contains(&"75 Ability Power")
                && crypt_lines.contains(&"30% Magic Penetration")
                && crypt_lines.contains(&"20 Ability Haste"),
            "Cryptbloom stats should each appear on their own line: {:?}",
            crypt_lines
        );
        assert!(
            cryptbloom.summary.contains("Life from Death") && cryptbloom.summary.contains("heals"),
            "Cryptbloom summary should describe Life from Death passive: {}",
            cryptbloom.summary
        );

        let blackfire =
            get_item_by_id("2503").expect("Blackfire Torch (2503) should exist in bundle");
        let bf_lines: Vec<&str> = blackfire.summary.lines().collect();
        assert!(
            bf_lines.contains(&"80 Ability Power")
                && bf_lines.contains(&"600 Mana")
                && bf_lines.contains(&"20 Ability Haste"),
            "Blackfire Torch stats should each appear on their own line: {:?}",
            bf_lines
        );
        assert!(
            blackfire.summary.contains("\n\nBaleful Blaze\n")
                && blackfire.summary.contains("\n\nBlackfire\n"),
            "Blackfire Torch passive headers should be separated onto their own lines: {}",
            blackfire.summary
        );
        assert!(
            !blackfire.summary.contains(" .") && !blackfire.summary.contains(" ,"),
            "Blackfire Torch summary should not have spaces before punctuation: {}",
            blackfire.summary
        );

        let hexplate =
            get_item_by_id("3073").expect("Experimental Hexplate (3073) should exist in bundle");
        assert!(
            !hexplate.summary.contains("Mana is spent") && !hexplate.summary.contains(" % "),
            "Experimental Hexplate must have accurate resolved Overdrive stats: {}",
            hexplate.summary
        );

        for item in list_items(None, None, false) {
            assert!(
                !item.summary.trim().is_empty(),
                "item {} ({}) should have a non-empty summary",
                item.id,
                item.name
            );
            assert!(
                !item.summary.contains('<') && !item.summary.contains('>'),
                "item {} ({}) leaked raw HTML tags: {}",
                item.id,
                item.name,
                item.summary
            );
            assert!(
                !item.summary.contains('@')
                    && !item.summary.contains("{{")
                    && !item.summary.contains("%i:"),
                "item {} ({}) leaked unresolved tooltip placeholders: {}",
                item.id,
                item.name,
                item.summary
            );
            assert!(
                !item.summary.contains(" .")
                    && !item.summary.contains(" ,")
                    && !item.summary.contains(" ;")
                    && !item.summary.contains("(0s)"),
                "item {} ({}) has formatting/punctuation artifacts: {}",
                item.id,
                item.name,
                item.summary
            );
        }
    }

    #[test]
    fn all_availability_ranks_standard_above_event_above_unavailable() {
        let garen_all = score_augments_for_champion(
            "Garen",
            None,
            None,
            &[],
            AvailabilityFilter::All,
        );
        assert!(!garen_all.is_empty());

        let bucket = |rec: &AugmentRecommendation| -> u8 {
            if rec.available && !rec.is_event {
                2
            } else if rec.is_event {
                1
            } else {
                0
            }
        };

        for pair in garen_all.windows(2) {
            assert!(
                bucket(&pair[0]) >= bucket(&pair[1]),
                "expected standard available >= event >= unavailable under All filter, got {} (avail={}, event={}) before {} (avail={}, event={})",
                pair[0].id,
                pair[0].available,
                pair[0].is_event,
                pair[1].id,
                pair[1].available,
                pair[1].is_event
            );
        }

        // Quick-search fail-safe: searching an event augment ("thrash") or unavailable augment ("overflow")
        // under `AvailabilityFilter::All` returns it with accurate `is_event` / `available` flags.
        let thrash = score_augments_for_champion(
            "Garen",
            Some("thrash"),
            None,
            &[],
            AvailabilityFilter::All,
        );
        assert!(thrash.iter().any(|a| a.id == "thrash" && a.is_event));

        let overflow = score_augments_for_champion(
            "Garen",
            Some("overflow"),
            None,
            &[],
            AvailabilityFilter::All,
        );
        assert!(overflow.iter().any(|a| a.id == "overflow" && !a.available && !a.is_event));
    }

    #[test]
    fn already_picked_tags_boost_compounding_synergy_and_expose_full_tags() {
        let base_recs = score_augments_for_champion(
            "Brand",
            None,
            None,
            &[],
            AvailabilityFilter::Available,
        );
        let crit_aug = base_recs
            .iter()
            .find(|a| a.tags.iter().any(|t| t == "crit") && a.score < 90.0)
            .expect("expected at least one non-capped crit-tagged augment on Brand");
        assert!(
            !crit_aug.matched_tags.iter().any(|t| t == "crit"),
            "Brand does not prefer crit by default"
        );

        let boosted_recs = score_augments_for_champion(
            "Brand",
            None,
            None,
            &["crit".to_string()],
            AvailabilityFilter::Available,
        );
        let boosted = boosted_recs
            .iter()
            .find(|a| a.id == crit_aug.id)
            .expect("same augment present");
        assert!(
            (boosted.score - (crit_aug.score + 8.0)).abs() < 1e-6,
            "expected +8.0 compounding synergy boost on {}, got {} -> {}",
            crit_aug.id,
            crit_aug.score,
            boosted.score
        );
        assert!(boosted.matched_tags.iter().any(|t| t == "crit"));
    }
}
