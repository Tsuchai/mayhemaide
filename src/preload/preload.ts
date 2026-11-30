import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC_CHANNELS,
  type AppStatus,
  type AugmentRecommendation,
  type ChampionProfile,
  type MayhemApi,
  type RecommendRequest
} from '../shared/types';

const mayhemApi: MayhemApi = {
  getStatus: (): Promise<AppStatus> => ipcRenderer.invoke(IPC_CHANNELS.GET_STATUS),
  listChampions: (): Promise<ChampionProfile[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.LIST_CHAMPIONS),
  recommendAugments: (req: RecommendRequest): Promise<AugmentRecommendation[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.RECOMMEND_AUGMENTS, req),
  toggleOverlay: (): Promise<boolean> => ipcRenderer.invoke(IPC_CHANNELS.TOGGLE_OVERLAY),
  onStatusUpdated: (callback: (status: AppStatus) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: AppStatus) => callback(status);
    ipcRenderer.on(IPC_CHANNELS.STATUS_UPDATED, listener);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.STATUS_UPDATED, listener);
  }
};

contextBridge.exposeInMainWorld('mayhemApi', mayhemApi);
