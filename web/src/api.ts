import initWasm, {
  core_version,
  list_champions,
  recommend_augments,
  recommend_build
} from './wasm/mayhem_wasm';
import type {
  AugmentRecommendation,
  ChampionBuild,
  ChampionProfile,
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
