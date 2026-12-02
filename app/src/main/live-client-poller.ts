import https from 'node:https';
import type { NativeBridge } from './native-bridge';
import type { OverwolfStateUpdate } from './overwolf-bridge';

const LIVE_CLIENT_URL = 'https://127.0.0.1:2999/liveclientdata/allgamedata';
const POLL_INTERVAL_MS = 2500;
const REQUEST_TIMEOUT_MS = 1200;

/**
 * Compliance-safe, read-only poller for Riot's documented local Live Client Data API.
 * Provides live champion and game-mode detection even when Overwolf GEP is in standby.
 */
export class LiveClientPoller {
  private timer: NodeJS.Timeout | null = null;
  private inFlight = false;
  private lastDetected = false;
  private lastChampion = '';
  private lastGameMode = '';

  constructor(
    private readonly nativeBridge: NativeBridge,
    private readonly onStateUpdate: (patch: OverwolfStateUpdate) => void
  ) {}

  public start(): void {
    if (this.timer) {
      return;
    }
    void this.pollOnce();
    this.timer = setInterval(() => {
      void this.pollOnce();
    }, POLL_INTERVAL_MS);
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async pollOnce(): Promise<void> {
    if (this.inFlight) {
      return;
    }
    this.inFlight = true;
    try {
      const raw = await this.fetchLiveClientJson();
      const snapshot = this.nativeBridge.parseLiveClientSnapshot(raw);
      if (!snapshot) {
        return;
      }

      const champion = snapshot.championName || '';
      const gameMode = snapshot.gameMode || 'UNKNOWN';
      if (!this.lastDetected || champion !== this.lastChampion || gameMode !== this.lastGameMode) {
        this.lastDetected = true;
        this.lastChampion = champion;
        this.lastGameMode = gameMode;
        this.onStateUpdate({
          gameDetected: true,
          activeChampion: champion,
          activeGameMode: gameMode
        });
      }
    } catch {
      // 127.0.0.1:2999 is only open during an active League match; connection refused is expected when idle.
      if (this.lastDetected) {
        this.lastDetected = false;
        this.lastChampion = '';
        this.lastGameMode = '';
        this.onStateUpdate({
          gameDetected: false,
          activeChampion: '',
          activeGameMode: 'IDLE'
        });
      }
    } finally {
      this.inFlight = false;
    }
  }

  private fetchLiveClientJson(): Promise<string> {
    return new Promise((resolve, reject) => {
      const req = https.request(
        LIVE_CLIENT_URL,
        {
          method: 'GET',
          // Riot's local Live Client Data API uses a self-signed certificate on 127.0.0.1:2999.
          rejectUnauthorized: false,
          timeout: REQUEST_TIMEOUT_MS
        },
        (res) => {
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            res.resume();
            reject(new Error(`HTTP ${res.statusCode ?? 0}`));
            return;
          }
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        }
      );

      req.on('timeout', () => {
        req.destroy(new Error('Request timed out'));
      });
      req.on('error', reject);
      req.end();
    });
  }
}
