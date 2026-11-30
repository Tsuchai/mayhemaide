/// <reference types="@overwolf/ow-electron" />
/// <reference types="@overwolf/ow-electron-packages-types" />

import path from 'node:path';
import { app, BrowserWindow } from 'electron';
import type { NativeBridge } from './native-bridge';

/** Overwolf Game ID for League of Legends (includes ARAM / Mayhem). */
const LOL_GAME_ID = 5426;

/**
 * Compliance-safe GEP feature subscriptions.
 * Explicitly excludes any forbidden enemy timer / cooldown scraping.
 */
const LOL_GEP_FEATURES = [
  'gep_internal',
  'live_client_data',
  'gameMode',
  'matchState',
  'augments'
];

export interface OverwolfStateUpdate {
  overwolfActive?: boolean;
  gameDetected?: boolean;
  overlayInjected?: boolean;
  overlayVisible?: boolean;
  activeChampion?: string;
  activeGameMode?: string;
}

export class OverwolfBridge {
  private overlayWindow: BrowserWindow | null = null;
  private overlayVisible = false;
  private overlayInitialized = false;
  private gepInitialized = false;

  constructor(
    private readonly nativeBridge: NativeBridge,
    private readonly onStateUpdate: (patch: OverwolfStateUpdate) => void
  ) {}

  public initialize(): void {
    const packages = app.overwolf?.packages;

    if (!packages) {
      console.warn(
        '[OverwolfBridge] Overwolf packages unavailable. Ensure you run via `ow-electron` with Dev Mode credentials.'
      );
      this.onStateUpdate({ overwolfActive: false });
      return;
    }

    this.onStateUpdate({ overwolfActive: true });

    packages.on('ready', (_event, packageName) => {
      if (packageName === 'overlay') {
        this.setupOverlay(packages);
      } else if (packageName === 'gep') {
        this.setupGep(packages);
      }
    });

    packages.on('failed-to-initialize', (_event, packageName) => {
      console.error(`[OverwolfBridge] Failed to initialize Overwolf package: ${packageName}`);
    });

    // Also attach immediately if packages are already ready.
    if (packages.overlay) {
      this.setupOverlay(packages);
    }
    if (packages.gep) {
      this.setupGep(packages);
    }
  }

  private setupOverlay(packages: overwolf.packages.OverwolfPackageManager): void {
    if (this.overlayInitialized) {
      return;
    }
    this.overlayInitialized = true;

    const { overlay } = packages;

    overlay.registerGames({
      gamesIds: [LOL_GAME_ID]
    });

    overlay.on('game-launched', (event, gameInfo) => {
      if (gameInfo.id !== LOL_GAME_ID) {
        return;
      }
      this.onStateUpdate({ gameDetected: true });
      // Safe, Overwolf-sanctioned overlay injection (never custom DX hooking).
      event.inject();
    });

    overlay.on('game-injected', async () => {
      this.onStateUpdate({ overlayInjected: true });
      await this.ensureOverlayWindow(overlay);
    });

    overlay.on('game-exit', () => {
      this.onStateUpdate({
        gameDetected: false,
        overlayInjected: false,
        overlayVisible: false,
        activeChampion: '',
        activeGameMode: ''
      });
      this.destroyOverlayWindow();
    });

    overlay.on('shared-texture-unavailable', async (reason) => {
      if (reason === 'gpuAdapterMismatch') {
        const pref = await overlay.getGpuPreference();
        if (pref !== 'highPerformance') {
          await overlay.setGpuPreference('highPerformance');
          console.warn(
            '[OverwolfBridge] Switched GPU preference to highPerformance. Restart required.'
          );
        }
      }
    });
  }

  private setupGep(packages: overwolf.packages.OverwolfPackageManager): void {
    if (this.gepInitialized) {
      return;
    }
    this.gepInitialized = true;

    const { gep } = packages;

    gep.on('game-detected', async (event, gameId) => {
      if (gameId !== LOL_GAME_ID) {
        return;
      }
      event.enable();
      try {
        await gep.setRequiredFeatures(gameId, LOL_GEP_FEATURES);
      } catch (err) {
        console.error('[OverwolfBridge] Failed to set GEP required features:', err);
      }
    });

    gep.on('new-info-update', (_event, _gameId, data) => {
      this.handleGepInfo(data.category, data.key, data.value);
    });
  }

  private handleGepInfo(category: string, key: string, value: unknown): void {
    if (category === 'gameMode' && typeof value === 'string') {
      this.onStateUpdate({ activeGameMode: value });
      return;
    }

    if (category === 'live_client_data' && key === 'all_game_data' && typeof value === 'string') {
      try {
        const snapshot = this.nativeBridge.parseLiveClientSnapshot(value);
        if (snapshot) {
          this.onStateUpdate({
            activeChampion: snapshot.championName,
            activeGameMode: snapshot.gameMode
          });
        }
      } catch (err) {
        console.warn('[OverwolfBridge] Could not parse live_client_data snapshot:', err);
      }
    }
  }

  private async ensureOverlayWindow(
    overlay: overwolf.packages.OverwolfPackageManager['overlay']
  ): Promise<void> {
    if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
      return;
    }

    const owWindow = await overlay.createWindow({
      name: 'mayhem-aide-hud',
      width: 360,
      height: 520,
      x: 24,
      y: 120,
      transparent: true,
      resizable: true,
      passthrough: 'noPassThrough',
      webPreferences: {
        preload: path.resolve(__dirname, '..', 'preload', 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });

    const win = owWindow.window;
    this.overlayWindow = win;
    await win.loadFile(path.resolve(__dirname, '..', 'renderer', 'overlay', 'index.html'));

    this.overlayVisible = true;
    this.onStateUpdate({ overlayVisible: true });
  }

  public toggleOverlay(): boolean {
    if (!this.overlayWindow || this.overlayWindow.isDestroyed()) {
      this.createStandaloneHudWindow();
      return this.overlayVisible;
    }
    if (this.overlayVisible) {
      this.overlayWindow.hide();
      this.overlayVisible = false;
    } else {
      this.overlayWindow.show();
      this.overlayVisible = true;
    }
    this.onStateUpdate({ overlayVisible: this.overlayVisible });
    return this.overlayVisible;
  }

  /**
   * Borderless / local dev fallback HUD when Overwolf's overlay package is in standby.
   * Automatically replaced if Overwolf injects into an active game.
   */
  private createStandaloneHudWindow(): void {
    const win = new BrowserWindow({
      width: 360,
      height: 520,
      x: 24,
      y: 120,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: true,
      webPreferences: {
        preload: path.resolve(__dirname, '..', 'preload', 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });

    win.setAlwaysOnTop(true, 'screen-saver');
    win.loadFile(path.resolve(__dirname, '..', 'renderer', 'overlay', 'index.html'));
    win.on('closed', () => {
      if (this.overlayWindow === win) {
        this.overlayWindow = null;
        this.overlayVisible = false;
        this.onStateUpdate({ overlayVisible: false });
      }
    });

    this.overlayWindow = win;
    this.overlayVisible = true;
    this.onStateUpdate({ overlayVisible: true });
  }

  public getOverlayWindow(): BrowserWindow | null {
    return this.overlayWindow;
  }

  private destroyOverlayWindow(): void {
    if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
      this.overlayWindow.close();
    }
    this.overlayWindow = null;
    this.overlayVisible = false;
  }
}
