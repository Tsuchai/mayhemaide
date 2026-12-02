import type { MayhemApi } from '../shared/types';

declare global {
  interface Window {
    mayhemApi: MayhemApi;
  }
}

export {};
