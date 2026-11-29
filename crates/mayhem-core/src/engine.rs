use crate::models::{
    AugmentDefinition, AugmentRecommendation, AugmentTier, ChampionProfile, LiveMatchSnapshot,
};
use serde::Deserialize;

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

/// Starter sample augments for initial development and UI verification.
/// Replace/extend with a curated JSON dataset loaded at runtime.
pub fn starter_augments() -> Vec<AugmentDefinition> {
    vec![
        AugmentDefinition {
            id: "jeweled-gauntlet".into(),
            name: "Jeweled Gauntlet".into(),
            tier: AugmentTier::Prismatic,
            summary: "Your abilities can critically strike for bonus damage.".into(),
            tags: vec!["ap".into(), "crit".into(), "burst".into(), "ability-damage".into()],
            warnings: vec!["Weak without AP or ability-focused scaling.".into()],
        },
        AugmentDefinition {
            id: "mystic-punch".into(),
            name: "Mystic Punch".into(),
            tier: AugmentTier::Prismatic,
            summary: "Attacks reduce your remaining ability cooldowns on hit.".into(),
            tags: vec!["on-hit".into(), "attack-speed".into(), "ability-haste".into()],
            warnings: vec![],
        },
        AugmentDefinition {
            id: "infernal-conduit".into(),
            name: "Infernal Conduit".into(),
            tier: AugmentTier::Prismatic,
            summary: "Abilities apply a stacking burn that refunds basic ability cooldowns.".into(),
            tags: vec!["burn".into(), "dot".into(), "ability-haste".into(), "ap".into()],
            warnings: vec![],
        },
        AugmentDefinition {
            id: "recursion".into(),
            name: "Recursion".into(),
            tier: AugmentTier::Gold,
            summary: "Grants a large flat amount of Ability Haste.".into(),
            tags: vec!["ability-haste".into(), "poke".into(), "support".into()],
            warnings: vec![],
        },
        AugmentDefinition {
            id: "phenomenal-evil".into(),
            name: "Phenomenal Evil".into(),
            tier: AugmentTier::Gold,
            summary: "Gain permanent AP whenever you hit enemy champions with abilities.".into(),
            tags: vec!["ap".into(), "poke".into(), "dot".into()],
            warnings: vec![],
        },
        AugmentDefinition {
            id: "deft".into(),
            name: "Deft".into(),
            tier: AugmentTier::Silver,
            summary: "Grants bonus Attack Speed.".into(),
            tags: vec!["attack-speed".into(), "on-hit".into(), "crit".into()],
            warnings: vec![],
        },
    ]
}

/// Starter champion profiles for local testing before full dataset integration.
pub fn starter_champions() -> Vec<ChampionProfile> {
    vec![
        ChampionProfile {
            id: "ezreal".into(),
            name: "Ezreal".into(),
            preferred_tags: vec![
                "on-hit".into(),
                "ability-haste".into(),
                "poke".into(),
                "ability-damage".into(),
            ],
            anti_synergy_tags: vec!["tank".into()],
        },
        ChampionProfile {
            id: "brand".into(),
            name: "Brand".into(),
            preferred_tags: vec!["burn".into(), "dot".into(), "ap".into(), "ability-damage".into()],
            anti_synergy_tags: vec!["attack-speed".into(), "on-hit".into()],
        },
        ChampionProfile {
            id: "jinx".into(),
            name: "Jinx".into(),
            preferred_tags: vec!["crit".into(), "attack-speed".into(), "on-hit".into()],
            anti_synergy_tags: vec!["heal-shield".into()],
        },
    ]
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

/// Score and filter augments for a given champion and optional search/tier filter.
pub fn score_augments_for_champion(
    champion_name: &str,
    search_query: Option<&str>,
    tier_filter: Option<AugmentTier>,
    already_picked_tags: &[String],
) -> Vec<AugmentRecommendation> {
    let champions = starter_champions();
    let target = normalize(champion_name);
    let profile = champions
        .iter()
        .find(|c| normalize(&c.id) == target || normalize(&c.name) == target);

    let query = search_query.map(normalize).unwrap_or_default();

    let mut results: Vec<AugmentRecommendation> = starter_augments()
        .into_iter()
        .filter(|aug| tier_filter.as_ref().is_none_or(|t| *t == aug.tier))
        .filter(|aug| {
            if query.is_empty() {
                return true;
            }
            normalize(&aug.name).contains(&query)
                || aug.tags.iter().any(|t| normalize(t).contains(&query))
        })
        .map(|aug| {
            let mut score: f64 = match aug.tier {
                AugmentTier::Prismatic => 55.0,
                AugmentTier::Gold => 48.0,
                AugmentTier::Silver => 42.0,
            };

            let mut matched_tags = Vec::new();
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

            let clamped = score.clamp(0.0, 100.0);
            AugmentRecommendation {
                id: aug.id,
                name: aug.name,
                tier: aug.tier,
                summary: aug.summary,
                score: clamped,
                grade: score_to_grade(clamped),
                matched_tags,
                warnings: aug.warnings,
            }
        })
        .collect();

    results.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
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
        let recs = score_augments_for_champion("Brand", None, None, &[]);
        assert!(!recs.is_empty());
        assert_eq!(recs[0].id, "infernal-conduit");
        assert!(recs[0].score > recs.last().unwrap().score);
    }

    #[test]
    fn search_query_filters_augments_case_insensitively() {
        let recs = score_augments_for_champion("Ezreal", Some("mystic"), None, &[]);
        assert_eq!(recs.len(), 1);
        assert_eq!(recs[0].id, "mystic-punch");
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
