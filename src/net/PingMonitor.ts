export type PingStatus = 'probing' | 'online' | 'offline';

export interface PingSnapshot {
  status: PingStatus;
  rttMs: number | null;
  emaMs: number | null;
  lastOkAt: number;
}

const POLL_INTERVAL_MS = 4000;
const PROBE_TIMEOUT_MS = 2500;

function resolveHealthUrl(): string {
  const envUrl = (import.meta.env.VITE_WS_URL ?? '').trim();
  if (!envUrl) {
    return '/healthz';
  }
  try {
    const httpLike = envUrl.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:');
    const parsed = new URL(httpLike, window.location.origin);
    return `${parsed.origin}/healthz`;
  } catch {
    return '/healthz';
  }
}

export class PingMonitor {
  private readonly healthUrl: string;
  private readonly listeners = new Set<(snapshot: PingSnapshot) => void>();

  private timerId: number | undefined;
  private running = false;
  private inFlight = false;
  private activeController: AbortController | null = null;
  private consecutiveFailures = 0;

  private snapshot: PingSnapshot = {
    status: 'probing',
    rttMs: null,
    emaMs: null,
    lastOkAt: 0,
  };

  private readonly onVisibilityChange = (): void => {
    if (!this.running) return;
    if (document.visibilityState === 'visible') {
      void this.probeNow();
    }
  };

  constructor() {
    this.healthUrl = resolveHealthUrl();
  }

  getSnapshot(): PingSnapshot {
    return { ...this.snapshot };
  }

  subscribe(listener: (snapshot: PingSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    if (document.visibilityState === 'visible') {
      void this.probeNow();
    }
    this.timerId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void this.probeNow();
      }
    }, POLL_INTERVAL_MS);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.clearInterval(this.timerId);
    this.timerId = undefined;
    this.activeController?.abort();
    this.activeController = null;
  }

  async probeNow(): Promise<void> {
    if (this.inFlight) return;
    this.inFlight = true;

    const controller = new AbortController();
    this.activeController = controller;
    const abortTimer = window.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    const t0 = performance.now();

    try {
      const res = await fetch(this.healthUrl, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const body = (await res.json()) as { ok?: unknown };
      if (body?.ok !== true) {
        throw new Error('Invalid /healthz payload');
      }
      const rttMs = Math.max(1, Math.round(performance.now() - t0));
      const prevEma = this.snapshot.emaMs;
      const emaMs = prevEma === null ? rttMs : Math.round(prevEma * 0.65 + rttMs * 0.35);
      this.consecutiveFailures = 0;
      this.snapshot = {
        status: 'online',
        rttMs,
        emaMs,
        lastOkAt: Date.now(),
      };
      if (this.running) {
        this.emit();
      }
    } catch {
      this.consecutiveFailures += 1;
      // Keep 'probing' on initial cold-start failure so Render wakes show "WAKING..."
      if (this.snapshot.lastOkAt === 0 && this.consecutiveFailures < 2) {
        this.snapshot = {
          status: 'probing',
          rttMs: null,
          emaMs: null,
          lastOkAt: 0,
        };
      } else {
        this.snapshot = {
          ...this.snapshot,
          status: 'offline',
          rttMs: null,
          emaMs: null,
        };
      }
      if (this.running) {
        this.emit();
      }
    } finally {
      window.clearTimeout(abortTimer);
      if (this.activeController === controller) {
        this.activeController = null;
      }
      this.inFlight = false;
    }
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      fn(snap);
    }
  }
}
