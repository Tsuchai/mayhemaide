#![deny(clippy::all)]

use mayhem_core::{engine, models as core};
use napi::bindgen_prelude::*;
use napi_derive::napi;

#[napi(string_enum)]
#[derive(Debug, PartialEq, Eq)]
pub enum AugmentTier {
    Silver,
    Gold,
    Prismatic,
}

impl From<AugmentTier> for core::AugmentTier {
    fn from(value: AugmentTier) -> Self {
        match value {
            AugmentTier::Silver => Self::Silver,
            AugmentTier::Gold => Self::Gold,
            AugmentTier::Prismatic => Self::Prismatic,
        }
    }
}

impl From<core::AugmentTier> for AugmentTier {
    fn from(value: core::AugmentTier) -> Self {
        match value {
            core::AugmentTier::Silver => Self::Silver,
            core::AugmentTier::Gold => Self::Gold,
            core::AugmentTier::Prismatic => Self::Prismatic,
        }
    }
}

#[napi(string_enum)]
#[derive(Debug, PartialEq, Eq)]
pub enum AvailabilityFilter {
    Available,
    Unavailable,
    Event,
    All,
}

impl From<AvailabilityFilter> for core::AvailabilityFilter {
    fn from(value: AvailabilityFilter) -> Self {
        match value {
            AvailabilityFilter::Available => Self::Available,
            AvailabilityFilter::Unavailable => Self::Unavailable,
            AvailabilityFilter::Event => Self::Event,
            AvailabilityFilter::All => Self::All,
        }
    }
}

#[napi(object)]
#[derive(Debug, Clone)]
pub struct ChampionProfile {
    pub id: String,
    pub name: String,
    pub icon: String,
    pub preferred_tags: Vec<String>,
    pub anti_synergy_tags: Vec<String>,
    pub capabilities: Vec<String>,
}

impl From<core::ChampionProfile> for ChampionProfile {
    fn from(c: core::ChampionProfile) -> Self {
        Self {
            id: c.id,
            name: c.name,
            icon: c.icon,
            preferred_tags: c.preferred_tags,
            anti_synergy_tags: c.anti_synergy_tags,
            capabilities: c.capabilities,
        }
    }
}

#[napi(object)]
#[derive(Debug, Clone)]
pub struct AugmentRecommendation {
    pub id: String,
    pub name: String,
    pub tier: AugmentTier,
    pub icon: String,
    pub summary: String,
    pub score: f64,
    pub grade: String,
    pub tags: Vec<String>,
    pub matched_tags: Vec<String>,
    pub warnings: Vec<String>,
    pub available: bool,
    pub is_event: bool,
    pub pick_rate: Option<f64>,
    pub win_rate: Option<f64>,
    pub win_rate_diff: Option<f64>,
    pub sample_games: Option<u32>,
}

impl From<core::AugmentRecommendation> for AugmentRecommendation {
    fn from(a: core::AugmentRecommendation) -> Self {
        Self {
            id: a.id,
            name: a.name,
            tier: a.tier.into(),
            icon: a.icon,
            summary: a.summary,
            score: a.score,
            grade: a.grade,
            tags: a.tags,
            matched_tags: a.matched_tags,
            warnings: a.warnings,
            available: a.available,
            is_event: a.is_event,
            pick_rate: a.pick_rate,
            win_rate: a.win_rate,
            win_rate_diff: a.win_rate_diff,
            sample_games: a.sample_games,
        }
    }
}

#[napi(object)]
#[derive(Debug, Clone)]
pub struct LiveMatchSnapshot {
    pub champion_name: String,
    pub game_mode: String,
    pub is_mayhem_or_aram: bool,
    pub game_time_seconds: f64,
    pub current_gold: f64,
    pub level: u32,
}

impl From<core::LiveMatchSnapshot> for LiveMatchSnapshot {
    fn from(s: core::LiveMatchSnapshot) -> Self {
        Self {
            champion_name: s.champion_name,
            game_mode: s.game_mode,
            is_mayhem_or_aram: s.is_mayhem_or_aram,
            game_time_seconds: s.game_time_seconds,
            current_gold: s.current_gold,
            level: s.level,
        }
    }
}

#[napi(object)]
#[derive(Debug, Clone)]
pub struct ItemDefinition {
    pub id: String,
    pub name: String,
    pub icon: String,
    pub summary: String,
    pub gold_total: u32,
    pub gold_base: u32,
    pub purchasable: bool,
    pub depth: u32,
    pub tags: Vec<String>,
    pub from_items: Vec<String>,
    pub into_items: Vec<String>,
    pub is_completed: bool,
    pub is_boots: bool,
    pub is_starter: bool,
}

impl From<core::ItemDefinition> for ItemDefinition {
    fn from(i: core::ItemDefinition) -> Self {
        Self {
            id: i.id,
            name: i.name,
            icon: i.icon,
            summary: i.summary,
            gold_total: i.gold_total,
            gold_base: i.gold_base,
            purchasable: i.purchasable,
            depth: i.depth,
            tags: i.tags,
            from_items: i.from_items,
            into_items: i.into_items,
            is_completed: i.is_completed,
            is_boots: i.is_boots,
            is_starter: i.is_starter,
        }
    }
}

#[napi(object)]
#[derive(Debug, Clone)]
pub struct ChampionBuild {
    pub champion_id: String,
    pub champion_name: String,
    pub is_curated: bool,
    pub source: String,
    pub boots: Option<ItemDefinition>,
    pub core: Vec<ItemDefinition>,
    pub situational: Vec<ItemDefinition>,
    pub total_gold: u32,
    pub note: String,
}

impl From<core::ChampionBuild> for ChampionBuild {
    fn from(b: core::ChampionBuild) -> Self {
        Self {
            champion_id: b.champion_id,
            champion_name: b.champion_name,
            is_curated: b.is_curated,
            source: b.source,
            boots: b.boots.map(Into::into),
            core: b.core.into_iter().map(Into::into).collect(),
            situational: b.situational.into_iter().map(Into::into).collect(),
            total_gold: b.total_gold,
            note: b.note,
        }
    }
}

/// Health-check function to confirm the Rust napi-rs addon loaded in Electron.
#[napi]
pub fn core_version() -> String {
    mayhem_core::core_version().to_string()
}

/// Return the curated champion profiles available in the local dataset.
#[napi]
pub fn list_champions() -> Vec<ChampionProfile> {
    engine::starter_champions()
        .into_iter()
        .map(Into::into)
        .collect()
}

/// Return ARAM: Mayhem items from the local dataset, with optional filtering.
#[napi]
pub fn list_items(
    search_query: Option<String>,
    tag_filter: Option<String>,
    completed_only: Option<bool>,
) -> Vec<ItemDefinition> {
    engine::list_items(
        search_query.as_deref(),
        tag_filter.as_deref(),
        completed_only.unwrap_or(false),
    )
    .into_iter()
    .map(Into::into)
    .collect()
}

/// Look up a single ARAM: Mayhem item by ID.
#[napi]
pub fn get_item(item_id: String) -> Option<ItemDefinition> {
    engine::get_item_by_id(&item_id).map(Into::into)
}

/// Recommend a generic ARAM: Mayhem item build (boots + 5 core + 3 situational) for a champion.
#[napi]
pub fn recommend_build(champion_name: String) -> ChampionBuild {
    engine::recommend_build_for_champion(&champion_name).into()
}

/// Score and filter ARAM: Mayhem augments for the active champion.
#[napi]
pub fn recommend_augments(
    champion_name: String,
    search_query: Option<String>,
    tier_filter: Option<AugmentTier>,
    already_picked_tags: Option<Vec<String>>,
    availability_filter: Option<AvailabilityFilter>,
) -> Vec<AugmentRecommendation> {
    let tags = already_picked_tags.unwrap_or_default();
    engine::score_augments_for_champion(
        &champion_name,
        search_query.as_deref(),
        tier_filter.map(Into::into),
        &tags,
        availability_filter
            .map(Into::into)
            .unwrap_or(core::AvailabilityFilter::Available),
    )
    .into_iter()
    .map(Into::into)
    .collect()
}

/// Parse raw JSON from Riot's local Live Client Data endpoint (`127.0.0.1:2999`).
#[napi]
pub fn parse_live_client_snapshot(raw_json: String) -> Result<LiveMatchSnapshot> {
    engine::parse_live_client_data(&raw_json)
        .map(Into::into)
        .map_err(|err| Error::new(Status::InvalidArg, err))
}
