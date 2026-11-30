#![deny(clippy::all)]

pub mod engine;
pub mod models;

use models::{
    AugmentRecommendation, AugmentTier, AvailabilityFilter, ChampionBuild, ChampionProfile,
    ItemDefinition, LiveMatchSnapshot,
};
use napi::bindgen_prelude::*;
use napi_derive::napi;

/// Health-check function to confirm the Rust napi-rs addon loaded in Electron.
#[napi]
pub fn core_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// Return the curated champion profiles available in the local dataset.
#[napi]
pub fn list_champions() -> Vec<ChampionProfile> {
    engine::starter_champions()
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
}

/// Look up a single ARAM: Mayhem item by ID.
#[napi]
pub fn get_item(item_id: String) -> Option<ItemDefinition> {
    engine::get_item_by_id(&item_id)
}

/// Recommend a generic ARAM: Mayhem item build (boots + 5 core + 3 situational) for a champion.
#[napi]
pub fn recommend_build(champion_name: String) -> ChampionBuild {
    engine::recommend_build_for_champion(&champion_name)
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
        tier_filter,
        &tags,
        availability_filter.unwrap_or(AvailabilityFilter::Available),
    )
}

/// Parse raw JSON from Riot's local Live Client Data endpoint (`127.0.0.1:2999`).
#[napi]
pub fn parse_live_client_snapshot(raw_json: String) -> Result<LiveMatchSnapshot> {
    engine::parse_live_client_data(&raw_json)
        .map_err(|err| Error::new(Status::InvalidArg, err))
}
