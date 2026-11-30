use napi_derive::napi;
use serde::{Deserialize, Serialize};

/// Augment rarity tier in ARAM: Mayhem.
#[napi(string_enum)]
#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum AugmentTier {
    Silver,
    Gold,
    Prismatic,
}

/// Filter for champion augment availability.
#[napi(string_enum)]
#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum AvailabilityFilter {
    Available,
    Unavailable,
    All,
}

/// Static definition of an augment in the curated dataset.
#[napi(object)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AugmentDefinition {
    pub id: String,
    pub name: String,
    pub tier: AugmentTier,
    #[serde(default)]
    pub icon: String,
    pub summary: String,
    /// Synergy tags such as "on-hit", "ability-haste", "burn", "heal-shield", "crit".
    pub tags: Vec<String>,
    /// Anti-synergies or important mechanic warnings.
    pub warnings: Vec<String>,
}

/// Curated champion profile describing preferred synergy tags and capabilities.
#[napi(object)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChampionProfile {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub icon: String,
    pub preferred_tags: Vec<String>,
    pub anti_synergy_tags: Vec<String>,
    #[serde(default)]
    pub capabilities: Vec<String>,
}

/// Scored augment recommendation returned to the Electron UI.
#[napi(object)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AugmentRecommendation {
    pub id: String,
    pub name: String,
    pub tier: AugmentTier,
    #[serde(default)]
    pub icon: String,
    pub summary: String,
    pub score: f64,
    pub grade: String,
    pub matched_tags: Vec<String>,
    pub warnings: Vec<String>,
    pub available: bool,
    pub pick_rate: Option<f64>,
    pub win_rate: Option<f64>,
    pub win_rate_diff: Option<f64>,
    pub sample_games: Option<u32>,
}

/// Normalized snapshot parsed from Riot's local Live Client Data API or Overwolf GEP.
#[napi(object)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LiveMatchSnapshot {
    pub champion_name: String,
    pub game_mode: String,
    pub is_mayhem_or_aram: bool,
    pub game_time_seconds: f64,
    pub current_gold: f64,
    pub level: u32,
}
