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
    Event,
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

/// Static definition of a League item available in ARAM: Mayhem.
#[napi(object)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ItemDefinition {
    /// Riot DDragon numeric item ID as a string (e.g. "3089") or curated slug.
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub icon: String,
    #[serde(default)]
    pub summary: String,
    pub gold_total: u32,
    pub gold_base: u32,
    pub purchasable: bool,
    /// DDragon item depth (1 = basic, 2 = epic, 3+ = legendary/completed).
    #[serde(default)]
    pub depth: u32,
    /// Normalized tags (DDragon + synergy tags such as "ap", "ad", "crit", "ability-haste").
    #[serde(default)]
    pub tags: Vec<String>,
    /// Component item IDs this item builds from.
    #[serde(default)]
    pub from_items: Vec<String>,
    /// Item IDs this item upgrades into.
    #[serde(default)]
    pub into_items: Vec<String>,
    /// True when the item is a completed/final item (no further upgrades).
    #[serde(default)]
    pub is_completed: bool,
    #[serde(default)]
    pub is_boots: bool,
    #[serde(default)]
    pub is_starter: bool,
}

/// Generic recommended item build for a champion in ARAM: Mayhem.
#[napi(object)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChampionBuild {
    pub champion_id: String,
    pub champion_name: String,
    /// True when sourced from curated overrides, false when empirical or auto-generated.
    pub is_curated: bool,
    /// Build provenance: "curated", "empirical" (match data), or "auto" (tag heuristic).
    pub source: String,
    pub boots: Option<ItemDefinition>,
    /// 5 core completed items (combined with boots = 6-slot build).
    pub core: Vec<ItemDefinition>,
    /// 3 situational completed items.
    pub situational: Vec<ItemDefinition>,
    pub total_gold: u32,
    #[serde(default)]
    pub note: String,
}
