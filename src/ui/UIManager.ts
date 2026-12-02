import {
  EventBus,
  GameOverReason,
  GameSettings,
  GameState,
  MobileControlScheme,
  PlatformMode,
  WORLD_HALF_SIZE,
} from '../types';
import { TownWorld } from '../world/TownWorld';
import { PoliceUnit } from '../entities/PoliceManager';
import { TouchController, TouchInputSnapshot } from './TouchController';

export interface GameSummaryStats {
  score: number;
  survivalTime: number;
  bestDrift: number;
  copsJuked: number;
  peakHeat: number;
  reason: GameOverReason;
}

export interface UIActions {
  onStartGame: () => void;
  onResumeGame: () => void;
  onRestartGame: () => void;
  onPauseGame: () => void;
  onToggleMute: () => void;
  onToggleReduceShake: () => void;
  onSetPlatformMode: (mode: PlatformMode) => void;
  onSetMobileControlScheme: (scheme: MobileControlScheme) => void;
  onRingBell: () => void;
}

type ScreenId = 'title' | 'hud' | 'pause' | 'gameover';

export class UIManager {
  private readonly root: HTMLElement;
  private readonly hudEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly pauseEl: HTMLElement;
  private readonly gameOverEl: HTMLElement;
  private readonly touchController: TouchController;

  private readonly scoreValEl: HTMLElement;
  private readonly timeValEl: HTMLElement;
  private readonly heatStarsEl: HTMLElement;
  private readonly popupStackEl: HTMLElement;
  private readonly bustedBannerEl: HTMLElement;
  private readonly bustedBarEl: HTMLElement;
  private readonly healthBarEl: HTMLElement;
  private readonly healthPctEl: HTMLElement;
  private readonly speedNumEl: HTMLElement;
  private readonly driftBarEl: HTMLElement;
  private readonly driftStatusEl: HTMLElement;
  private readonly balanceSubEl: HTMLElement;

  // Mobile top-strip mirrors (keep lower thumb zones 100% clear)
  private readonly mobileHealthBarEl: HTMLElement;
  private readonly mobileHealthPctEl: HTMLElement;
  private readonly mobileSpeedEl: HTMLElement;
  private readonly mobileLeanEl: HTMLElement;
  private readonly mobileDriftBarEl: HTMLElement;
  private readonly mobileDriftStatusEl: HTMLElement;
  private readonly mobileControlsBoxEl: HTMLElement;
  private readonly pcControlsGridEl: HTMLElement;

  private readonly muteHudBtn: HTMLButtonElement;
  private readonly mutePauseBtn: HTMLButtonElement;
  private readonly shakePauseBtn: HTMLButtonElement;
  private readonly platformPauseBtn: HTMLButtonElement;
  private readonly schemePauseBtn: HTMLButtonElement;
  private readonly bellHudBtn: HTMLButtonElement;
  private readonly lookHudBtn: HTMLButtonElement;
  private readonly fullscreenHudBtn: HTMLButtonElement;
  private readonly fullscreenTitleBtn: HTMLButtonElement;
  private readonly fullscreenPauseBtn: HTMLButtonElement;

  private readonly optPlatformPc: HTMLButtonElement;
  private readonly optPlatformMobile: HTMLButtonElement;
  private readonly optSchemeJoystick: HTMLButtonElement;
  private readonly optSchemeButtons: HTMLButtonElement;

  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapCtx: CanvasRenderingContext2D;
  private readonly balanceCanvas: HTMLCanvasElement;
  private readonly balanceCtx: CanvasRenderingContext2D;

  private readonly screenStack: ScreenId[] = ['title'];
  private score = 0;
  private platformMode: PlatformMode = 'pc';

  constructor(
    container: HTMLElement,
    private readonly bus: EventBus,
    private readonly actions: UIActions,
  ) {
    this.root = container;
    this.root.innerHTML = this.renderTemplate();

    this.hudEl = this.q('.hud');
    this.titleEl = this.q('#screen-title');
    this.pauseEl = this.q('#screen-pause');
    this.gameOverEl = this.q('#screen-gameover');
    this.touchController = new TouchController(this.root);

    this.scoreValEl = this.q('#hud-score');
    this.timeValEl = this.q('#hud-time');
    this.heatStarsEl = this.q('#hud-heat-stars');
    this.popupStackEl = this.q('#hud-popups');
    this.bustedBannerEl = this.q('#hud-busted-banner');
    this.bustedBarEl = this.q('#hud-busted-bar');
    this.healthBarEl = this.q('#hud-health-bar');
    this.healthPctEl = this.q('#hud-health-pct');
    this.speedNumEl = this.q('#hud-speed');
    this.driftBarEl = this.q('#hud-drift-bar');
    this.driftStatusEl = this.q('#hud-drift-status');
    this.balanceSubEl = this.q('#hud-balance-sub');

    this.mobileHealthBarEl = this.q('#m-health-bar');
    this.mobileHealthPctEl = this.q('#m-health-pct');
    this.mobileSpeedEl = this.q('#m-speed');
    this.mobileLeanEl = this.q('#m-lean');
    this.mobileDriftBarEl = this.q('#m-drift-bar');
    this.mobileDriftStatusEl = this.q('#m-drift-status');
    this.mobileControlsBoxEl = this.q('#title-mobile-schemes');
    this.pcControlsGridEl = this.q('#title-pc-controls');

    this.muteHudBtn = this.q('#btn-mute-hud') as HTMLButtonElement;
    this.mutePauseBtn = this.q('#btn-mute-pause') as HTMLButtonElement;
    this.shakePauseBtn = this.q('#btn-shake-pause') as HTMLButtonElement;
    this.platformPauseBtn = this.q('#btn-platform-pause') as HTMLButtonElement;
    this.schemePauseBtn = this.q('#btn-scheme-pause') as HTMLButtonElement;
    this.bellHudBtn = this.q('#btn-bell-hud') as HTMLButtonElement;
    this.lookHudBtn = this.q('#btn-look-hud') as HTMLButtonElement;
    this.fullscreenHudBtn = this.q('#btn-fullscreen-hud') as HTMLButtonElement;
    this.fullscreenTitleBtn = this.q('#btn-fullscreen-title') as HTMLButtonElement;
    this.fullscreenPauseBtn = this.q('#btn-fullscreen-pause') as HTMLButtonElement;

    this.optPlatformPc = this.q('#opt-platform-pc') as HTMLButtonElement;
    this.optPlatformMobile = this.q('#opt-platform-mobile') as HTMLButtonElement;
    this.optSchemeJoystick = this.q('#opt-scheme-joystick') as HTMLButtonElement;
    this.optSchemeButtons = this.q('#opt-scheme-buttons') as HTMLButtonElement;

    this.minimapCanvas = this.q('#minimap-canvas') as HTMLCanvasElement;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;
    this.balanceCanvas = this.q('#balance-canvas') as HTMLCanvasElement;
    this.balanceCtx = this.balanceCanvas.getContext('2d')!;

    this.bindEvents();
    this.subscribeBus();
    this.applyScreenStack();
  }

  private q(selector: string): HTMLElement {
    const el = this.root.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`Missing UI element: ${selector}`);
    return el;
  }

  private renderTemplate(): string {
    return `
      <div class="hud hidden" aria-live="polite">
        <div class="hud-top-left">
          <div class="panel hud-main-card">
            <div class="heat-stars" id="hud-heat-stars">
              <span>HEAT</span>
              <span class="star active">★</span>
              <span class="star">★</span>
              <span class="star">★</span>
              <span class="star">★</span>
              <span class="star">★</span>
            </div>
            <div class="score-row">
              <div class="score-val" id="hud-score">0</div>
              <div class="time-val" id="hud-time">0:00</div>
            </div>
            <div class="mobile-only-hp">
              <div class="meter-label" style="margin-top: 6px; margin-bottom: 2px;">
                <span>HP</span>
                <span id="m-health-pct">100%</span>
              </div>
              <div class="bar-track mobile-hp-track">
                <div class="bar-fill health" id="m-health-bar"></div>
              </div>
            </div>
          </div>
        </div>

        <div class="hud-top-center">
          <div class="panel mobile-telemetry-pill">
            <div class="m-tele-row">
              <span class="m-speed"><strong id="m-speed">0</strong> KM/H</span>
              <span class="m-lean" id="m-lean">Lean 3° R</span>
              <span class="m-drift-label" id="m-drift-status">READY</span>
            </div>
            <div class="bar-track mobile-drift-track">
              <div class="bar-fill drift" id="m-drift-bar"></div>
            </div>
          </div>
          <div class="busted-banner hidden" id="hud-busted-banner">
            <div class="busted-label">POLICE CLOSING IN — KEEP MOVING!</div>
            <div class="bar-track"><div class="bar-fill busted" id="hud-busted-bar"></div></div>
          </div>
          <div class="popup-stack" id="hud-popups"></div>
        </div>

        <div class="hud-top-right">
          <div class="hud-actions">
            <button type="button" class="icon-btn mobile-only-btn" id="btn-bell-hud" title="Bell (B)">🔔</button>
            <button type="button" class="icon-btn mobile-only-btn" id="btn-look-hud" title="Look Back (C)">👁️</button>
            <button type="button" class="icon-btn mobile-only-btn" id="btn-fullscreen-hud" title="Toggle Fullscreen">⛶</button>
            <button type="button" class="icon-btn" id="btn-mute-hud" title="Mute (M)">🔊 Sound</button>
            <button type="button" class="icon-btn" id="btn-pause-hud" title="Pause (Esc)">⏸ Pause</button>
          </div>
          <div class="minimap-wrap">
            <canvas id="minimap-canvas" width="160" height="160"></canvas>
          </div>
        </div>

        <div class="hud-bottom-left">
          <div class="panel balance-card">
            <canvas class="balance-canvas" id="balance-canvas" width="76" height="48"></canvas>
            <div class="balance-text">
              <div class="balance-title">Sidecar Balance</div>
              <div class="balance-sub" id="hud-balance-sub">Heavy Right (+X)</div>
            </div>
          </div>
          <div class="panel">
            <div class="meter-label">
              <span>Sike-Kar Sturdiness</span>
              <span id="hud-health-pct">100%</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill health" id="hud-health-bar"></div>
            </div>
          </div>
        </div>

        <div class="hud-bottom-center">
          <div class="panel" style="padding: 6px 12px; font-size: 12px; color: var(--text-muted);">
            <span class="kbd">WASD</span> Drive · <span class="kbd">Space</span> Drift Boost ·
            <span class="kbd">B</span> Bell · <span class="kbd">C</span> Look Back
          </div>
        </div>

        <div class="hud-bottom-right">
          <div class="panel speed-panel">
            <div class="speed-readout">
              <span class="speed-num" id="hud-speed">0</span>
              <span class="speed-unit">KM/H</span>
            </div>
            <div class="meter-label" style="margin-top: 6px;">
              <span>Drift Boost</span>
              <span id="hud-drift-status">READY</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill drift" id="hud-drift-bar"></div>
            </div>
            <div class="bell-hint">Gold Alleys = Cop Shortcuts · [B] Bell</div>
          </div>
        </div>
      </div>

      <!-- Title Screen -->
      <div class="overlay" id="screen-title" role="dialog" aria-modal="true">
        <div class="modal-card">
          <span class="badge">Yangon Street Chase · 3D Arcade</span>
          <h1 class="modal-title">SIKE-KAR DRIFT</h1>
          <p class="modal-sub">
            Outrun patrol cruisers around the Golden Pagoda, thread narrow lantern alleys, and master
            Myanmar's side-heavy three-wheeled Sike-Kar!
          </p>
          <div class="feature-list">
            <div class="feature-item">
              <strong>⚖️ Heavy Passenger Side</strong>
              The right-side passenger seat pulls your steering &amp; tilts the frame rightward. Feather left to hold straight!
            </div>
            <div class="feature-item">
              <strong>🔥 Drift &amp; Mini-Boost</strong>
              Hold Drift while turning to kick the rear wheel out, charge sparks, and release for a speed burst.
            </div>
            <div class="feature-item">
              <strong>🏮 Sike-Kar Shortcuts</strong>
              Slip through narrow 5m lantern alleys where wider police cars struggle—or bait them into corners!
            </div>
            <div class="feature-item">
              <strong>🍵 Laphet Yay Pickups</strong>
              Grab glowing green tea stops to repair sturdiness (+25% HP) and trigger an instant getaway surge.
            </div>
          </div>

          <div class="setup-box">
            <div class="setup-label">Playing On</div>
            <div class="segmented-row" role="group" aria-label="Platform Mode">
              <button type="button" class="seg-btn" id="opt-platform-pc">🖥️ PC (Keyboard)</button>
              <button type="button" class="seg-btn" id="opt-platform-mobile">📱 Mobile (Touch)</button>
            </div>

            <div class="mobile-schemes-wrap hidden" id="title-mobile-schemes">
              <div class="setup-label" style="margin-top: 10px;">Mobile Control Style (Changeable in Settings)</div>
              <div class="scheme-grid" role="group" aria-label="Mobile Control Style">
                <button type="button" class="scheme-card" id="opt-scheme-joystick">
                  <span class="scheme-title">🕹️ Virtual Joystick</span>
                  <span class="scheme-desc">Left: Analog Joystick · Right: Gas, Brake &amp; Drift</span>
                </button>
                <button type="button" class="scheme-card" id="opt-scheme-buttons">
                  <span class="scheme-title">🎛️ Classic Buttons</span>
                  <span class="scheme-desc">Left: Front ▲ / Back ▼ · Right: Turn ◀ ▶ &amp; Drift</span>
                </button>
              </div>
            </div>
          </div>

          <div class="controls-grid" id="title-pc-controls">
            <span><span class="kbd">W / ↑</span> Pedal</span>
            <span><span class="kbd">A D / ← →</span> Steer</span>
            <span><span class="kbd">S / ↓</span> Brake / Reverse</span>
            <span><span class="kbd">Space</span> Drift</span>
            <span><span class="kbd">B</span> Brass Bell</span>
            <span><span class="kbd">C</span> Look Back</span>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" id="btn-start">Start Driving</button>
            <button type="button" class="btn btn-secondary hidden" id="btn-fullscreen-title">⛶ Fullscreen</button>
          </div>
        </div>
      </div>

      <!-- Pause Overlay -->
      <div class="overlay hidden" id="screen-pause" role="dialog" aria-modal="true">
        <div class="modal-card">
          <span class="badge">Game Paused &amp; Settings</span>
          <h2 class="modal-title" style="font-size: 30px;">Take a Tea Break</h2>
          <p class="modal-sub">Switch control schemes, device mode, audio, or screen shake anytime.</p>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" id="btn-resume">Resume Chase</button>
            <button type="button" class="btn btn-secondary" id="btn-restart-pause">Restart</button>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-secondary" id="btn-platform-pause">Mode: PC Keyboard</button>
            <button type="button" class="btn btn-secondary" id="btn-scheme-pause">Mobile: Virtual Joystick</button>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-secondary" id="btn-mute-pause">Sound: ON</button>
            <button type="button" class="btn btn-secondary" id="btn-shake-pause">Screen Shake: ON</button>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-secondary hidden" id="btn-fullscreen-pause">Fullscreen: OFF</button>
          </div>
        </div>
      </div>

      <!-- Game Over Overlay -->
      <div class="overlay hidden" id="screen-gameover" role="dialog" aria-modal="true">
        <div class="modal-card">
          <span class="badge" id="gameover-badge">Chase Ended</span>
          <h2 class="modal-title" id="gameover-title">BUSTED!</h2>
          <p class="modal-sub" id="gameover-sub">The patrol boxed in your Sike-Kar.</p>
          <div class="stats-grid">
            <div class="stat-box"><div class="label">Final Score</div><div class="val" id="go-score">0</div></div>
            <div class="stat-box"><div class="label">Time Survived</div><div class="val" id="go-time">0:00</div></div>
            <div class="stat-box"><div class="label">Cops Juked</div><div class="val" id="go-jukes">0</div></div>
            <div class="stat-box"><div class="label">Best Drift / Peak Heat</div><div class="val" id="go-best">0 / ★1</div></div>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" id="btn-retry">Drive Again</button>
          </div>
        </div>
      </div>

      ${TouchController.template()}
    `;
  }

  private bindEvents(): void {
    this.q('#btn-start').addEventListener('click', () => this.actions.onStartGame());
    this.q('#btn-resume').addEventListener('click', () => this.actions.onResumeGame());
    this.q('#btn-restart-pause').addEventListener('click', () => this.actions.onRestartGame());
    this.q('#btn-retry').addEventListener('click', () => this.actions.onRestartGame());
    this.q('#btn-pause-hud').addEventListener('click', () => this.actions.onPauseGame());
    this.muteHudBtn.addEventListener('click', () => this.actions.onToggleMute());
    this.mutePauseBtn.addEventListener('click', () => this.actions.onToggleMute());
    this.shakePauseBtn.addEventListener('click', () => this.actions.onToggleReduceShake());

    // Title screen platform & mobile scheme choosers
    this.optPlatformPc.addEventListener('click', () => this.actions.onSetPlatformMode('pc'));
    this.optPlatformMobile.addEventListener('click', () => this.actions.onSetPlatformMode('mobile'));
    this.optSchemeJoystick.addEventListener('click', () =>
      this.actions.onSetMobileControlScheme('joystick'),
    );
    this.optSchemeButtons.addEventListener('click', () =>
      this.actions.onSetMobileControlScheme('buttons'),
    );

    // Pause settings toggles
    this.platformPauseBtn.addEventListener('click', () => {
      const next: PlatformMode = this.platformMode === 'mobile' ? 'pc' : 'mobile';
      this.actions.onSetPlatformMode(next);
    });
    this.schemePauseBtn.addEventListener('click', () => {
      const currentlyJoystick = this.optSchemeJoystick.classList.contains('active');
      const next: MobileControlScheme = currentlyJoystick ? 'buttons' : 'joystick';
      if (this.platformMode !== 'mobile') {
        this.actions.onSetPlatformMode('mobile');
      }
      this.actions.onSetMobileControlScheme(next);
    });

    // Mobile HUD utility buttons (Bell + Hold Look Back + Fullscreen)
    this.bellHudBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.actions.onRingBell();
    });
    this.lookHudBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.touchController.setLookBackHeld(true);
    });
    const releaseLook = () => this.touchController.setLookBackHeld(false);
    this.lookHudBtn.addEventListener('pointerup', releaseLook);
    this.lookHudBtn.addEventListener('pointercancel', releaseLook);
    this.lookHudBtn.addEventListener('pointerleave', releaseLook);

    this.fullscreenHudBtn.addEventListener('click', () => {
      void this.toggleFullscreen();
    });
    this.fullscreenTitleBtn.addEventListener('click', () => {
      void this.toggleFullscreen();
    });
    this.fullscreenPauseBtn.addEventListener('click', () => {
      void this.toggleFullscreen();
    });
    document.addEventListener('fullscreenchange', () => this.syncFullscreenButtons());
    document.addEventListener('webkitfullscreenchange', () => this.syncFullscreenButtons());
    this.syncFullscreenButtons();

    // Keyboard navigation on overlays (Enter / Space / Arrow focus)
    window.addEventListener('keydown', (e) => {
      const top = this.screenStack[this.screenStack.length - 1];
      if (top === 'hud') return;

      if (top === 'title' && (e.key === 'Enter' || e.key === ' ')) {
        // Allow Space/Enter to activate focused chooser button or start game
        const active = document.activeElement as HTMLElement | null;
        if (active && active.tagName === 'BUTTON' && active.id !== 'btn-start') {
          return;
        }
        e.preventDefault();
        this.actions.onStartGame();
        return;
      }
      if (top === 'gameover' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        this.actions.onRestartGame();
        return;
      }
      if (
        top === 'pause' &&
        (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        const buttons = Array.from(this.pauseEl.querySelectorAll<HTMLButtonElement>('button'));
        const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const dir = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
        const next = buttons[(idx + dir + buttons.length) % buttons.length];
        next?.focus();
        e.preventDefault();
      }
    });
  }

  private subscribeBus(): void {
    this.bus.on('scoreChanged', ({ score, delta }) => {
      if (score > 0) {
        this.score = score;
      } else if (delta > 0) {
        this.score += delta;
      }
      this.scoreValEl.textContent = Math.floor(this.score).toLocaleString();
    });

    this.bus.on('heatChanged', ({ heat }) => {
      const stars = this.heatStarsEl.querySelectorAll('.star');
      stars.forEach((s, idx) => {
        s.classList.toggle('active', idx < heat);
      });
    });

    this.bus.on('healthChanged', ({ health, maxHealth }) => {
      const pct = Math.max(0, Math.round((health / maxHealth) * 100));
      this.healthBarEl.style.width = `${pct}%`;
      this.healthPctEl.textContent = `${pct}%`;
      this.mobileHealthBarEl.style.width = `${pct}%`;
      this.mobileHealthPctEl.textContent = `${pct}%`;
    });

    this.bus.on('bustedChanged', ({ progress }) => {
      const active = progress > 1;
      this.bustedBannerEl.classList.toggle('hidden', !active);
      this.bustedBarEl.style.width = `${Math.min(100, progress).toFixed(1)}%`;
    });

    this.bus.on('driftChanged', ({ isDrifting, charge, tier, boostActive }) => {
      const widthPct = `${boostActive ? 100 : Math.min(100, charge)}%`;
      const superActive = tier === 2 || boostActive;
      const statusText = boostActive
        ? 'BOOSTING!'
        : isDrifting
          ? tier === 2
            ? 'SUPER READY!'
            : tier === 1
              ? 'MINI READY!'
              : 'DRIFTING...'
          : 'READY';

      this.driftBarEl.style.width = widthPct;
      this.driftBarEl.classList.toggle('super', superActive);
      this.driftStatusEl.textContent = statusText;

      this.mobileDriftBarEl.style.width = widthPct;
      this.mobileDriftBarEl.classList.toggle('super', superActive);
      this.mobileDriftStatusEl.textContent = statusText;
    });

    this.bus.on('popup', ({ text, tone }) => {
      const el = document.createElement('div');
      el.className = `event-pop ${tone === 'danger' ? 'danger' : tone === 'heal' ? 'heal' : ''}`;
      el.textContent = text;
      this.popupStackEl.prepend(el);
      while (this.popupStackEl.children.length > 3) {
        this.popupStackEl.lastElementChild?.remove();
      }
      window.setTimeout(() => {
        el.remove();
      }, 1700);
    });

    this.bus.on('settingsChanged', (s: GameSettings) => {
      this.platformMode = s.platformMode;
      const isMobile = s.platformMode === 'mobile';

      this.hudEl.classList.toggle('mobile-hud', isMobile);
      this.touchController.setScheme(s.mobileControlScheme);
      this.syncTouchVisibility();

      // Title screen chooser state
      this.optPlatformPc.classList.toggle('active', !isMobile);
      this.optPlatformMobile.classList.toggle('active', isMobile);
      this.mobileControlsBoxEl.classList.toggle('hidden', !isMobile);
      this.pcControlsGridEl.classList.toggle('hidden', isMobile);

      this.optSchemeJoystick.classList.toggle('active', s.mobileControlScheme === 'joystick');
      this.optSchemeButtons.classList.toggle('active', s.mobileControlScheme === 'buttons');

      // Pause & HUD labels
      this.muteHudBtn.textContent = isMobile ? (s.muted ? '🔇' : '🔊') : s.muted ? '🔇 Muted' : '🔊 Sound';
      this.q('#btn-pause-hud').textContent = isMobile ? '⏸' : '⏸ Pause';
      this.mutePauseBtn.textContent = s.muted ? 'Sound: OFF' : 'Sound: ON';
      this.shakePauseBtn.textContent = s.reduceShake ? 'Screen Shake: OFF' : 'Screen Shake: ON';
      this.platformPauseBtn.textContent = isMobile ? 'Mode: Mobile Touch' : 'Mode: PC Keyboard';
      this.schemePauseBtn.textContent =
        s.mobileControlScheme === 'joystick'
          ? 'Mobile: Virtual Joystick'
          : 'Mobile: Classic Buttons';
      this.fullscreenTitleBtn.classList.toggle('hidden', !isMobile);
      this.fullscreenPauseBtn.classList.toggle('hidden', !isMobile);
      this.syncFullscreenButtons();
    });
  }

  private isFullscreenActive(): boolean {
    const doc = document as unknown as {
      fullscreenElement?: Element | null;
      webkitFullscreenElement?: Element | null;
    };
    return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
  }

  private async toggleFullscreen(): Promise<void> {
    const doc = document as unknown as {
      exitFullscreen?: () => Promise<void>;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const rootEl = document.documentElement as unknown as {
      requestFullscreen?: (opts?: FullscreenOptions) => Promise<void>;
      webkitRequestFullscreen?: () => Promise<void> | void;
    };

    try {
      if (this.isFullscreenActive()) {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        } else {
          this.bus.emit('popup', { text: 'Fullscreen exit unsupported by browser', tone: 'gold' });
        }
      } else if (rootEl.requestFullscreen) {
        await rootEl.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
      } else if (rootEl.webkitRequestFullscreen) {
        await rootEl.webkitRequestFullscreen();
      } else {
        this.bus.emit('popup', { text: 'Fullscreen not supported by this browser', tone: 'gold' });
      }
    } catch {
      this.bus.emit('popup', { text: 'Fullscreen not supported by this browser', tone: 'gold' });
    }
    this.syncFullscreenButtons();
  }

  private syncFullscreenButtons(): void {
    const active = this.isFullscreenActive();
    this.fullscreenHudBtn.textContent = active ? '🗗' : '⛶';
    this.fullscreenHudBtn.classList.toggle('active', active);
    this.fullscreenTitleBtn.textContent = active ? '🗗 Exit Fullscreen' : '⛶ Fullscreen';
    this.fullscreenPauseBtn.textContent = active ? 'Fullscreen: ON' : 'Fullscreen: OFF';
  }

  getTouchInput(): TouchInputSnapshot {
    return this.touchController.getSnapshot();
  }

  setGameState(state: GameState, summary?: GameSummaryStats): void {
    this.screenStack.length = 0;
    if (state === 'title') {
      this.screenStack.push('title');
    } else if (state === 'playing') {
      this.screenStack.push('hud');
    } else if (state === 'paused') {
      this.screenStack.push('hud', 'pause');
    } else if (state === 'gameover') {
      this.screenStack.push('hud', 'gameover');
      if (summary) this.populateGameOver(summary);
    }
    this.applyScreenStack();
    this.syncTouchVisibility();
  }

  private syncTouchVisibility(): void {
    const top = this.screenStack[this.screenStack.length - 1];
    this.touchController.setVisible(top === 'hud' && this.platformMode === 'mobile');
  }

  private populateGameOver(summary: GameSummaryStats): void {
    const titleEl = this.q('#gameover-title');
    const subEl = this.q('#gameover-sub');
    if (summary.reason === 'busted') {
      titleEl.textContent = 'BUSTED!';
      subEl.textContent = 'Police cruisers boxed in your Sike-Kar before you could pedal clear.';
    } else {
      titleEl.textContent = 'SIKE-KAR WRECKED!';
      subEl.textContent = 'Too many heavy crashes — time to repair the spoked wheels and sidecar.';
    }
    this.q('#go-score').textContent = Math.floor(summary.score).toLocaleString();
    this.q('#go-time').textContent = this.formatTime(summary.survivalTime);
    this.q('#go-jukes').textContent = String(summary.copsJuked);
    this.q('#go-best').textContent = `${summary.bestDrift} / ★${summary.peakHeat}`;
  }

  private applyScreenStack(): void {
    const has = (id: ScreenId) => this.screenStack.includes(id);
    const top = this.screenStack[this.screenStack.length - 1];

    this.hudEl.classList.toggle('hidden', !has('hud'));
    this.titleEl.classList.toggle('hidden', !has('title'));
    this.pauseEl.classList.toggle('hidden', !has('pause'));
    this.gameOverEl.classList.toggle('hidden', !has('gameover'));

    if (top === 'title') {
      (this.q('#btn-start') as HTMLButtonElement).focus();
    } else if (top === 'pause') {
      (this.q('#btn-resume') as HTMLButtonElement).focus();
    } else if (top === 'gameover') {
      (this.q('#btn-retry') as HTMLButtonElement).focus();
    }
  }

  resetScoreDisplay(): void {
    this.score = 0;
    this.scoreValEl.textContent = '0';
    this.timeValEl.textContent = '0:00';
    this.popupStackEl.innerHTML = '';
  }

  updateLiveWidgets(
    speedMs: number,
    survivalTime: number,
    rollAngle: number,
    playerX: number,
    playerZ: number,
    playerYaw: number,
    world: TownWorld,
    cops: PoliceUnit[],
  ): void {
    const kmh = String(Math.round(Math.abs(speedMs) * 3.6));
    this.speedNumEl.textContent = kmh;
    this.mobileSpeedEl.textContent = kmh;
    this.timeValEl.textContent = this.formatTime(survivalTime);

    this.drawBalanceIndicator(rollAngle);
    this.drawMinimap(playerX, playerZ, playerYaw, world, cops);
  }

  private drawBalanceIndicator(rollAngle: number): void {
    const deg = Math.round((rollAngle * 180) / Math.PI);
    this.balanceSubEl.textContent =
      deg > 1 ? `Right Lean ${deg}° (Sidecar)` : deg < -1 ? `Left Lean ${Math.abs(deg)}°` : 'Balanced';
    this.mobileLeanEl.textContent =
      deg > 1 ? `Lean ${deg}° R` : deg < -1 ? `Lean ${Math.abs(deg)}° L` : 'Balanced';

    if (this.platformMode === 'mobile') return;

    const ctx = this.balanceCtx;
    const w = this.balanceCanvas.width;
    const h = this.balanceCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.8;
    const r = 26;

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(245, 185, 66, 0.75)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI * 1.5, Math.PI * 1.85);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r - 4);
    ctx.lineTo(cx, cy - r + 4);
    ctx.stroke();

    const needleAngle = -Math.PI / 2 + rollAngle * 3.2;
    ctx.strokeStyle = '#ffe07d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(needleAngle) * (r + 2), cy + Math.sin(needleAngle) * (r + 2));
    ctx.stroke();

    ctx.fillStyle = '#f5b942';
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawMinimap(
    px: number,
    pz: number,
    pyaw: number,
    world: TownWorld,
    cops: PoliceUnit[],
  ): void {
    const ctx = this.minimapCtx;
    const size = this.minimapCanvas.width;
    const half = size * 0.5;
    const scale = (size * 0.45) / WORLD_HALF_SIZE;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#181410';
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 4;
    const coords = [-96, -48, 0, 48, 96];
    for (const c of coords) {
      const p = half + c * scale;
      ctx.beginPath();
      ctx.moveTo(p, 8);
      ctx.lineTo(p, size - 8);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(8, p);
      ctx.lineTo(size - 8, p);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(245, 185, 66, 0.8)';
    ctx.lineWidth = 2;
    for (const a of world.alleyLines) {
      ctx.beginPath();
      ctx.moveTo(half + a.x1 * scale, half + a.z1 * scale);
      ctx.lineTo(half + a.x2 * scale, half + a.z2 * scale);
      ctx.stroke();
    }

    ctx.fillStyle = '#f5b942';
    ctx.beginPath();
    ctx.arc(half, half, 14 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#34d399';
    for (const pk of world.pickups) {
      if (!pk.active) continue;
      ctx.beginPath();
      ctx.arc(half + pk.pos.x * scale, half + pk.pos.z * scale, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    const flash = Math.floor(performance.now() / 220) % 2 === 0;
    for (const cop of cops) {
      ctx.fillStyle = cop.stunTimer > 0 ? '#9ca3af' : flash ? '#ff3b4a' : '#3888ff';
      ctx.beginPath();
      ctx.arc(half + cop.pos.x * scale, half + cop.pos.z * scale, 3.8, 0, Math.PI * 2);
      ctx.fill();
    }

    const mx = half + px * scale;
    const mz = half + pz * scale;
    ctx.save();
    ctx.translate(mx, mz);
    ctx.rotate(-pyaw);
    ctx.fillStyle = '#ffe07d';
    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private formatTime(sec: number): string {
    const total = Math.max(0, Math.floor(sec));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }
}
