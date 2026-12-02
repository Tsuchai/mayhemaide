import path from 'node:path';
import type {
  AugmentRecommendation,
  ChampionBuild,
  ChampionProfile,
  LiveMatchSnapshot,
  RecommendRequest
} from '../shared/types';

interface MayhemCoreModule {
  coreVersion: () => string;
  listChampions: () => ChampionProfile[];
  recommendAugments: (
    championName: string,
    searchQuery?: string | null,
    tierFilter?: string | null,
    alreadyPickedTags?: string[] | null,
    availabilityFilter?: string | null
  ) => AugmentRecommendation[];
  recommendBuild: (championName: string) => ChampionBuild;
  parseLiveClientSnapshot: (rawJson: string) => LiveMatchSnapshot;
}

export class NativeBridge {
  private core: MayhemCoreModule | null = null;
  private loadError: string | null = null;

  constructor() {
    this.tryLoad();
  }

  private tryLoad(): void {
    try {
      const addonPath = path.resolve(__dirname, '..', '..', '..', 'rust', 'mayhem-napi');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      this.core = require(addonPath) as MayhemCoreModule;
      this.loadError = null;
    } catch (error) {
      this.core = null;
      this.loadError =
        error instanceof Error
          ? error.message
          : 'Failed to load Rust native addon. Run `npm run build:native` first.';
    }
  }

  public isLoaded(): boolean {
    return this.core !== null;
  }

  public getVersion(): string | null {
    return this.core ? this.core.coreVersion() : null;
  }

  public getError(): string | null {
    return this.loadError;
  }

  public listChampions(): ChampionProfile[] {
    if (!this.core) {
      return [];
    }
    return this.core.listChampions();
  }

  public recommendAugments(req: RecommendRequest): AugmentRecommendation[] {
    if (!this.core) {
      return [];
    }
    return this.core.recommendAugments(
      req.championName,
      req.searchQuery ?? null,
      req.tierFilter ?? null,
      req.alreadyPickedTags ?? null,
      req.availabilityFilter ?? null
    );
  }

  public recommendBuild(championName: string): ChampionBuild | null {
    if (!this.core) {
      return null;
    }
    return this.core.recommendBuild(championName);
  }

  public parseLiveClientSnapshot(rawJson: string): LiveMatchSnapshot | null {
    if (!this.core) {
      return null;
    }
    return this.core.parseLiveClientSnapshot(rawJson);
  }
}
