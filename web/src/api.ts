import initWasm, {
  core_version,
  get_item,
  list_champions,
  list_items,
  recommend_augments,
  recommend_build
} from './wasm/mayhem_wasm';
import type {
  AugmentRecommendation,
  ChampionBuild,
  ChampionProfile,
  ItemDefinition,
  RecommendRequest
} from './types';

let initPromise: Promise<void> | null = null;

export async function ensureWasmReady(): Promise<string> {
  if (!initPromise) {
    initPromise = initWasm().then(() => undefined);
  }
  await initPromise;
  return core_version();
}

export async function listChampions(): Promise<ChampionProfile[]> {
  await ensureWasmReady();
  return list_champions() as ChampionProfile[];
}

export async function listItems(
  searchQuery?: string,
  tagFilter?: string,
  completedOnly?: boolean
): Promise<ItemDefinition[]> {
  await ensureWasmReady();
  return list_items(
    searchQuery ?? undefined,
    tagFilter ?? undefined,
    completedOnly ?? undefined
  ) as ItemDefinition[];
}

export async function getItem(itemId: string): Promise<ItemDefinition | null> {
  await ensureWasmReady();
  return (get_item(itemId) as ItemDefinition | null | undefined) ?? null;
}

export async function recommendAugments(req: RecommendRequest): Promise<AugmentRecommendation[]> {
  await ensureWasmReady();
  return recommend_augments(
    req.championName,
    req.searchQuery ?? undefined,
    req.tierFilter ?? undefined,
    req.alreadyPickedTags ?? undefined,
    req.availabilityFilter ?? undefined
  ) as AugmentRecommendation[];
}

export async function recommendBuild(championName: string): Promise<ChampionBuild | null> {
  await ensureWasmReady();
  return recommend_build(championName) as ChampionBuild;
}
