#![deny(clippy::all)]

use mayhem_core::{engine, models as core};
use serde::Serialize;
use wasm_bindgen::prelude::*;

/// Web-facing DTO matching `ChampionProfile` in `shared/types.ts` (camelCase).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChampionProfileDto {
    pub id: String,
    pub name: String,
    pub icon: String,
    pub preferred_tags: Vec<String>,
    pub anti_synergy_tags: Vec<String>,
    pub capabilities: Vec<String>,
}

impl From<core::ChampionProfile> for ChampionProfileDto {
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

/// Web-facing DTO matching `AugmentRecommendation` in `shared/types.ts` (camelCase).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AugmentRecommendationDto {
    pub id: String,
    pub name: String,
    pub tier: core::AugmentTier,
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

impl From<core::AugmentRecommendation> for AugmentRecommendationDto {
    fn from(a: core::AugmentRecommendation) -> Self {
        Self {
            id: a.id,
            name: a.name,
            tier: a.tier,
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

/// Web-facing DTO matching `ItemDefinition` in `shared/types.ts` (camelCase).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemDefinitionDto {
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

impl From<core::ItemDefinition> for ItemDefinitionDto {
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

/// Web-facing DTO matching `ChampionBuild` in `shared/types.ts` (camelCase).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChampionBuildDto {
    pub champion_id: String,
    pub champion_name: String,
    pub is_curated: bool,
    pub source: String,
    pub boots: Option<ItemDefinitionDto>,
    pub core: Vec<ItemDefinitionDto>,
    pub situational: Vec<ItemDefinitionDto>,
    pub total_gold: u32,
    pub note: String,
}

impl From<core::ChampionBuild> for ChampionBuildDto {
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

fn parse_tier(raw: Option<String>) -> Result<Option<core::AugmentTier>, String> {
    match raw.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(None),
        Some("Silver") => Ok(Some(core::AugmentTier::Silver)),
        Some("Gold") => Ok(Some(core::AugmentTier::Gold)),
        Some("Prismatic") => Ok(Some(core::AugmentTier::Prismatic)),
        Some(other) => Err(format!("Invalid augment tier: {other}")),
    }
}

fn parse_availability(raw: Option<String>) -> Result<core::AvailabilityFilter, String> {
    match raw.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        None | Some("Available") => Ok(core::AvailabilityFilter::Available),
        Some("Unavailable") => Ok(core::AvailabilityFilter::Unavailable),
        Some("Event") => Ok(core::AvailabilityFilter::Event),
        Some("All") => Ok(core::AvailabilityFilter::All),
        Some(other) => Err(format!("Invalid availability filter: {other}")),
    }
}

fn to_js<T: Serialize>(value: &T) -> Result<JsValue, JsValue> {
    serde_wasm_bindgen::to_value(value).map_err(|e| JsValue::from_str(&e.to_string()))
}

/// Core crate version string.
#[wasm_bindgen]
pub fn core_version() -> String {
    mayhem_core::core_version().to_string()
}

/// Return all curated champion profiles as a JS array of `ChampionProfile`.
#[wasm_bindgen]
pub fn list_champions() -> Result<JsValue, JsValue> {
    let list: Vec<ChampionProfileDto> = engine::starter_champions()
        .into_iter()
        .map(Into::into)
        .collect();
    to_js(&list)
}

/// Score and filter ARAM: Mayhem augments for the active champion.
#[wasm_bindgen]
pub fn recommend_augments(
    champion_name: String,
    search_query: Option<String>,
    tier_filter: Option<String>,
    already_picked_tags: Option<Vec<String>>,
    availability_filter: Option<String>,
) -> Result<JsValue, JsValue> {
    let tier = parse_tier(tier_filter).map_err(|e| JsValue::from_str(&e))?;
    let availability = parse_availability(availability_filter).map_err(|e| JsValue::from_str(&e))?;
    let tags = already_picked_tags.unwrap_or_default();

    let recs: Vec<AugmentRecommendationDto> = engine::score_augments_for_champion(
        &champion_name,
        search_query.as_deref(),
        tier,
        &tags,
        availability,
    )
    .into_iter()
    .map(Into::into)
    .collect();
    to_js(&recs)
}

/// Return ARAM: Mayhem items from the compiled data bundle, with optional filtering.
#[wasm_bindgen]
pub fn list_items(
    search_query: Option<String>,
    tag_filter: Option<String>,
    completed_only: Option<bool>,
) -> Result<JsValue, JsValue> {
    let items: Vec<ItemDefinitionDto> = engine::list_items(
        search_query.as_deref(),
        tag_filter.as_deref(),
        completed_only.unwrap_or(false),
    )
    .into_iter()
    .map(Into::into)
    .collect();
    to_js(&items)
}

/// Look up a single ARAM: Mayhem item by ID.
#[wasm_bindgen]
pub fn get_item(item_id: String) -> Result<JsValue, JsValue> {
    let item: Option<ItemDefinitionDto> = engine::get_item_by_id(&item_id).map(Into::into);
    to_js(&item)
}

/// Recommend a generic ARAM: Mayhem item build (boots + 5 core + 3 situational) for a champion.
#[wasm_bindgen]
pub fn recommend_build(champion_name: String) -> Result<JsValue, JsValue> {
    let build: ChampionBuildDto = engine::recommend_build_for_champion(&champion_name).into();
    to_js(&build)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dto_serialization_uses_expected_camel_case_keys() {
        let champs: Vec<ChampionProfileDto> = engine::starter_champions()
            .into_iter()
            .map(Into::into)
            .collect();
        assert!(!champs.is_empty());

        let first_champ = serde_json::to_value(&champs[0]).expect("serialize champion");
        let champ_obj = first_champ.as_object().expect("champion object");
        assert!(champ_obj.contains_key("preferredTags"));
        assert!(champ_obj.contains_key("antiSynergyTags"));
        assert!(!champ_obj.contains_key("preferred_tags"));

        let augs: Vec<AugmentRecommendationDto> = engine::score_augments_for_champion(
            "Brand",
            None,
            None,
            &[],
            core::AvailabilityFilter::Available,
        )
        .into_iter()
        .map(Into::into)
        .collect();
        assert!(!augs.is_empty());

        let first_aug = serde_json::to_value(&augs[0]).expect("serialize augment");
        let aug_obj = first_aug.as_object().expect("augment object");
        assert!(aug_obj.contains_key("tags"));
        assert!(aug_obj.contains_key("matchedTags"));
        assert!(aug_obj.contains_key("isEvent"));
        assert!(aug_obj.contains_key("pickRate"));
        assert!(aug_obj.contains_key("winRate"));
        assert!(aug_obj.contains_key("winRateDiff"));
        assert!(aug_obj.contains_key("sampleGames"));
        assert!(!aug_obj.contains_key("matched_tags"));
        assert!(!aug_obj.contains_key("is_event"));

        let build: ChampionBuildDto = engine::recommend_build_for_champion("Brand").into();
        let build_val = serde_json::to_value(&build).expect("serialize build");
        let build_obj = build_val.as_object().expect("build object");
        assert!(build_obj.contains_key("championId"));
        assert!(build_obj.contains_key("championName"));
        assert!(build_obj.contains_key("isCurated"));
        assert!(build_obj.contains_key("totalGold"));
        assert!(!build_obj.contains_key("total_gold"));

        if let Some(first_item) = build.core.first() {
            let item_val = serde_json::to_value(first_item).expect("serialize item");
            let item_obj = item_val.as_object().expect("item object");
            assert!(item_obj.contains_key("goldTotal"));
            assert!(item_obj.contains_key("goldBase"));
            assert!(item_obj.contains_key("fromItems"));
            assert!(item_obj.contains_key("intoItems"));
            assert!(item_obj.contains_key("isCompleted"));
            assert!(item_obj.contains_key("isBoots"));
            assert!(item_obj.contains_key("isStarter"));
            assert!(!item_obj.contains_key("gold_total"));
        }
    }

    #[test]
    fn filter_parsers_handle_valid_and_invalid_inputs() {
        assert_eq!(parse_tier(None).unwrap(), None);
        assert_eq!(parse_tier(Some("Prismatic".into())).unwrap(), Some(core::AugmentTier::Prismatic));
        assert!(parse_tier(Some("Platinum".into())).is_err());

        assert_eq!(parse_availability(None).unwrap(), core::AvailabilityFilter::Available);
        assert_eq!(parse_availability(Some("Event".into())).unwrap(), core::AvailabilityFilter::Event);
        assert!(parse_availability(Some("Unknown".into())).is_err());
    }
}
