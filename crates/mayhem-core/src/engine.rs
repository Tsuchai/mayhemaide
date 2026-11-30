use crate::models::{
    AugmentDefinition, AugmentRecommendation, AugmentTier, AvailabilityFilter, ChampionProfile,
    LiveMatchSnapshot,
};
use serde::Deserialize;
use std::borrow::Cow;
use std::collections::HashMap;
use std::sync::OnceLock;

const BUNDLE_JSON: &str = include_str!("../../../data/bundle.json");
const MIN_GAMES_FOR_WINRATE: u32 = 100;

#[derive(Debug, Clone, Deserialize)]
struct DataBundle {
    champions: Vec<ChampionProfile>,
    augments: Vec<BundleAugment>,
    #[serde(default)]
    overrides: Vec<AugmentOverride>,
    #[serde(default)]
    stats: HashMap<String, ChampionStats>,
}

#[derive(Debug, Clone, Default, Deserialize)]
struct ChampionStats {
    games: u32,
    wins: u32,
    #[serde(default)]
    augments: HashMap<String, AugmentStats>,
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
    excluded_capabilities: Vec<String>,
    #[serde(default)]
    allowed_champions: Vec<String>,
    #[serde(default)]
    excluded_champions: Vec<String>,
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

/// In debug builds, prefer `data/bundle.json` on disk for instant curated-data iteration,
/// falling back to the compile-time embedded bundle if missing or invalid.
fn load_bundle() -> Cow<'static, DataBundle> {
    if cfg!(debug_assertions) {
        if let Ok(raw) = std::fs::read_to_string("data/bundle.json") {
            if let Ok(parsed) = serde_json::from_str::<DataBundle>(&raw) {
                return Cow::Owned(parsed);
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

/// Normalize free-form champion or query names for case-insensitive matching.
fn normalize(value: &str) -> String {
    value
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

/// Convert a numeric score into a quick-read overlay grade.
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
                AvailabilityFilter::Available => available,
                AvailabilityFilter::Unavailable => !available,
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
                matched_tags,
                warnings,
                available,
                pick_rate,
                win_rate,
                win_rate_diff,
                sample_games,
            })
        })
        .collect();

    results.sort_by(|a, b| {
        b.win_rate
            .partial_cmp(&a.win_rate)
            .unwrap_or(std::cmp::Ordering::Equal)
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
            excluded_capabilities: vec![],
            allowed_champions: vec![],
            excluded_champions: vec![],
            warnings: vec![],
        };
        assert!(!is_augment_available(&mana_aug, Some(&champ), None));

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
            excluded_capabilities: vec![],
            allowed_champions: vec![],
            excluded_champions: vec![],
            warnings: vec![],
        };
        let mut aug_stats = HashMap::new();
        aug_stats.insert("deft".into(), AugmentStats { picks: 0, wins: 0 });
        let stats = ChampionStats {
            games: 500,
            wins: 250,
            augments: aug_stats,
        };
        assert!(!is_augment_available(&general_aug, Some(&champ), Some(&stats)));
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
}
