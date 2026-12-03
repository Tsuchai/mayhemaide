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
