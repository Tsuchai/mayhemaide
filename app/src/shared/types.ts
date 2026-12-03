export type AugmentTier = 'Silver' | 'Gold' | 'Prismatic';
export type AvailabilityFilter = 'Available' | 'Unavailable' | 'Event' | 'All';

export interface ChampionProfile {
  id: string;
  name: string;
  icon: string;
  preferredTags: string[];
  antiSynergyTags: string[];
  capabilities: string[];
}

export interface ItemDefinition {
  id: string;
  name: string;
  icon: string;
  summary: string;
  goldTotal: number;
  goldBase: number;
  purchasable: boolean;
  depth: number;
  tags: string[];
  fromItems: string[];
  intoItems: string[];
  isCompleted: boolean;
  isBoots: boolean;
  isStarter: boolean;
}

export interface ChampionBuild {
  championId: string;
  championName: string;
  isCurated: boolean;
  source?: string;
  boots?: ItemDefinition;
  core: ItemDefinition[];
  situational: ItemDefinition[];
  totalGold: number;
  note: string;
}

export interface AugmentRecommendation {
  id: string;
  name: string;
  tier: AugmentTier;
  icon: string;
  summary: string;
  score: number;
  grade: string;
  tags: string[];
  matchedTags: string[];
  warnings: string[];
  available: boolean;
  isEvent: boolean;
  pickRate?: number;
  winRate?: number;
  winRateDiff?: number;
  sampleGames?: number;
}

export interface RecommendRequest {
  championName: string;
  searchQuery?: string;
  tierFilter?: AugmentTier;
  alreadyPickedTags?: string[];
  availabilityFilter?: AvailabilityFilter;
}

export interface LiveMatchSnapshot {
  championName: string;
  gameMode: string;
  isMayhemOrAram: boolean;
  gameTimeSeconds: number;
  currentGold: number;
  level: number;
}

export interface AppStatus {
  rustCoreLoaded: boolean;
  rustCoreVersion: string | null;
  rustCoreError: string | null;
  overwolfActive: boolean;
  gameDetected: boolean;
  overlayInjected: boolean;
  overlayVisible: boolean;
  activeChampion: string;
  activeGameMode: string;
}

export interface MayhemApi {
  getStatus: () => Promise<AppStatus>;
  listChampions: () => Promise<ChampionProfile[]>;
  recommendAugments: (req: RecommendRequest) => Promise<AugmentRecommendation[]>;
  recommendBuild: (championName: string) => Promise<ChampionBuild | null>;
  toggleOverlay: () => Promise<boolean>;
  onStatusUpdated: (callback: (status: AppStatus) => void) => () => void;
}

export const IPC_CHANNELS = {
  GET_STATUS: 'mayhem:get-status',
  LIST_CHAMPIONS: 'mayhem:list-champions',
  RECOMMEND_AUGMENTS: 'mayhem:recommend-augments',
  RECOMMEND_BUILD: 'mayhem:recommend-build',
  TOGGLE_OVERLAY: 'mayhem:toggle-overlay',
  STATUS_UPDATED: 'mayhem:status-updated'
} as const;
