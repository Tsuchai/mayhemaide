import path from 'node:path';
import { app, BrowserWindow, globalShortcut, ipcMain } from 'electron';
import { IPC_CHANNELS, type AppStatus, type RecommendRequest } from '../shared/types';
import { LiveClientPoller } from './live-client-poller';
import { NativeBridge } from './native-bridge';
import { OverwolfBridge, type OverwolfStateUpdate } from './overwolf-bridge';

// Required before app.whenReady() so Overwolf shared textures render on the game's GPU adapter.
app.commandLine.appendSwitch('force_high_performance_gpu');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

const nativeBridge = new NativeBridge();
let desktopWindow: BrowserWindow | null = null;
let overwolfBridge: OverwolfBridge | null = null;
let liveClientPoller: LiveClientPoller | null = null;

const appStatus: AppStatus = {
  rustCoreLoaded: nativeBridge.isLoaded(),
  rustCoreVersion: nativeBridge.getVersion(),
  rustCoreError: nativeBridge.getError(),
  overwolfActive: false,
  gameDetected: false,
  overlayInjected: false,
  overlayVisible: false,
  activeChampion: 'Brand',
  activeGameMode: 'IDLE'
};

function broadcastStatus(): void {
  const targets = [desktopWindow, overwolfBridge?.getOverlayWindow() ?? null];
  for (const win of targets) {
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.STATUS_UPDATED, appStatus);
    }
  }
}

function applyStateUpdate(patch: OverwolfStateUpdate): void {
  Object.assign(appStatus, patch);
  broadcastStatus();
}

function createDesktopWindow(): void {
  desktopWindow = new BrowserWindow({
    width: 980,
    height: 700,
    minWidth: 760,
    minHeight: 560,
    title: 'Mayhem Aide',
    backgroundColor: '#091420',
    webPreferences: {
      preload: path.resolve(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  desktopWindow.loadFile(path.resolve(__dirname, '..', 'renderer', 'desktop', 'index.html'));
  desktopWindow.on('closed', () => {
    desktopWindow = null;
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.GET_STATUS, (): AppStatus => appStatus);

  ipcMain.handle(IPC_CHANNELS.LIST_CHAMPIONS, () => {
    return nativeBridge.listChampions();
  });

  ipcMain.handle(IPC_CHANNELS.RECOMMEND_AUGMENTS, (_event, req: RecommendRequest) => {
    return nativeBridge.recommendAugments(req);
  });

  ipcMain.handle(IPC_CHANNELS.RECOMMEND_BUILD, (_event, championName: string) => {
    return nativeBridge.recommendBuild(championName);
  });

  ipcMain.handle(IPC_CHANNELS.TOGGLE_OVERLAY, () => {
    return overwolfBridge ? overwolfBridge.toggleOverlay() : false;
  });
}

app.on('second-instance', () => {
  if (desktopWindow) {
    if (desktopWindow.isMinimized()) desktopWindow.restore();
    desktopWindow.focus();
  }
});

app.whenReady().then(() => {
  registerIpcHandlers();
  createDesktopWindow();

  overwolfBridge = new OverwolfBridge(nativeBridge, applyStateUpdate);
  overwolfBridge.initialize();

  liveClientPoller = new LiveClientPoller(nativeBridge, applyStateUpdate);
  liveClientPoller.start();

  // Standard opt-in hotkey to show/hide the in-game overlay HUD.
  globalShortcut.register('Alt+M', () => {
    overwolfBridge?.toggleOverlay();
  });
});

app.on('will-quit', () => {
  liveClientPoller?.stop();
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
