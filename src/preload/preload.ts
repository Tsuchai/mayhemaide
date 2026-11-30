import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppStatus,
  AugmentRecommendation,
  ChampionBuild,
  ChampionProfile,
  MayhemApi,
  RecommendRequest
} from '../shared/types';

// Sandboxed Electron preload scripts cannot require() relative local modules at runtime,
// so channel names are inlined here to match IPC_CHANNELS in src/shared/types.ts.
const CHANNELS = {
  GET_STATUS: 'mayhem:get-status',
  LIST_CHAMPIONS: 'mayhem:list-champions',
  RECOMMEND_AUGMENTS: 'mayhem:recommend-augments',
  RECOMMEND_BUILD: 'mayhem:recommend-build',
  TOGGLE_OVERLAY: 'mayhem:toggle-overlay',
  STATUS_UPDATED: 'mayhem:status-updated'
} as const;

const mayhemApi: MayhemApi = {
  getStatus: (): Promise<AppStatus> => ipcRenderer.invoke(CHANNELS.GET_STATUS),
  listChampions: (): Promise<ChampionProfile[]> =>
    ipcRenderer.invoke(CHANNELS.LIST_CHAMPIONS),
  recommendAugments: (req: RecommendRequest): Promise<AugmentRecommendation[]> =>
    ipcRenderer.invoke(CHANNELS.RECOMMEND_AUGMENTS, req),
  recommendBuild: (championName: string): Promise<ChampionBuild | null> =>
    ipcRenderer.invoke(CHANNELS.RECOMMEND_BUILD, championName),
  toggleOverlay: (): Promise<boolean> => ipcRenderer.invoke(CHANNELS.TOGGLE_OVERLAY),
  onStatusUpdated: (callback: (status: AppStatus) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: AppStatus) => callback(status);
    ipcRenderer.on(CHANNELS.STATUS_UPDATED, listener);
    return () => ipcRenderer.removeListener(CHANNELS.STATUS_UPDATED, listener);
  }
};

contextBridge.exposeInMainWorld('mayhemApi', mayhemApi);
