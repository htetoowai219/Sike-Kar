import {
  EventBus,
  GameMode,
  GameOverReason,
  GameSettings,
  GameState,
  MobileControlScheme,
  PlatformMode,
  SKILLS_CATALOG,
  SkillHudState,
  SkillId,
  SurvivalDurationSec,
  WORLD_HALF_SIZE,
} from '../types';
import { AVENUE_COORDS, TownWorld } from '../world/TownWorld';
import { PoliceUnit } from '../entities/PoliceManager';
import { TouchController, TouchInputSnapshot } from './TouchController';

export interface GameSummaryStats {
  score: number;
  survivalTime: number;
  bestDrift: number;
  copsJuked: number;
  peakHeat: number;
  mode: GameMode;
  reason: GameOverReason;
}

export interface UIActions {
  onOpenSetup: () => void;
  onOpenSkills: () => void;
  onOpenSettings: () => void;
  onBackToLanding: () => void;
  onStartGame: () => void;
  onResumeGame: () => void;
  onRestartGame: () => void;
  onPauseGame: () => void;
  onToggleMute: () => void;
  onToggleReduceShake: () => void;
  onSetPlatformMode: (mode: PlatformMode) => void;
  onSetMobileControlScheme: (scheme: MobileControlScheme) => void;
  onSetGameMode: (mode: GameMode) => void;
  onSetSurvivalDuration: (sec: SurvivalDurationSec) => void;
  onSetSkill: (skill: SkillId) => void;
  onActivateSkill: () => void;
  onRingBell: () => void;
}

type ScreenId = 'landing' | 'setup' | 'skills' | 'settings' | 'hud' | 'pause' | 'gameover';

export class UIManager {
  private readonly root: HTMLElement;
  private readonly hudEl: HTMLElement;
  private readonly landingEl: HTMLElement;
  private readonly setupEl: HTMLElement;
  private readonly skillsEl: HTMLElement;
  private readonly settingsEl: HTMLElement;
  private readonly pauseEl: HTMLElement;
  private readonly gameOverEl: HTMLElement;
  private readonly touchController: TouchController;

  private readonly scoreValEl: HTMLElement;
  private readonly timeValEl: HTMLElement;
  private readonly modeBadgeEl: HTMLElement;
  private readonly heatStarsEl: HTMLElement;
  private readonly popupStackEl: HTMLElement;
  private readonly bustedBannerEl: HTMLElement;
  private readonly bustedBarEl: HTMLElement;
  private readonly extractionBannerEl: HTMLElement;
  private readonly healthBarEl: HTMLElement;
  private readonly healthPctEl: HTMLElement;
  private readonly speedNumEl: HTMLElement;
  private readonly driftBarEl: HTMLElement;
  private readonly driftStatusEl: HTMLElement;
  private readonly balanceSubEl: HTMLElement;

  // Desktop skill slot
  private readonly hudSkillSlot: HTMLButtonElement;
  private readonly hudSkillCdFill: HTMLElement;
  private readonly hudSkillIcon: HTMLElement;
  private readonly hudSkillName: HTMLElement;
  private readonly hudSkillBadge: HTMLElement;

  // Mobile top-strip mirrors
  private readonly mobileHealthBarEl: HTMLElement;
  private readonly mobileHealthPctEl: HTMLElement;
  private readonly mobileSpeedEl: HTMLElement;
  private readonly mobileLeanEl: HTMLElement;
  private readonly mobileDriftBarEl: HTMLElement;
  private readonly mobileDriftStatusEl: HTMLElement;
  private readonly mobileControlsBoxEl: HTMLElement;

  private readonly muteHudBtn: HTMLButtonElement;
  private readonly muteSettingsBtn: HTMLButtonElement;
  private readonly shakeSettingsBtn: HTMLButtonElement;
  private readonly mutePauseBtn: HTMLButtonElement;
  private readonly shakePauseBtn: HTMLButtonElement;
  private readonly platformPauseBtn: HTMLButtonElement;
  private readonly schemePauseBtn: HTMLButtonElement;
  private readonly bellHudBtn: HTMLButtonElement;
  private readonly lookHudBtn: HTMLButtonElement;
  private readonly fullscreenHudBtn: HTMLButtonElement;
  private readonly fullscreenLandingBtn: HTMLButtonElement;
  private readonly fullscreenSettingsBtn: HTMLButtonElement;
  private readonly fullscreenPauseBtn: HTMLButtonElement;

  private readonly optPlatformPc: HTMLButtonElement;
  private readonly optPlatformMobile: HTMLButtonElement;
  private readonly optSchemeJoystick: HTMLButtonElement;
  private readonly optSchemeButtons: HTMLButtonElement;

  private readonly optModeInfinite: HTMLButtonElement;
  private readonly optModeSurvival: HTMLButtonElement;
  private readonly survivalTimerBox: HTMLElement;
  private readonly timePresetButtons = new Map<SurvivalDurationSec, HTMLButtonElement>();
  private readonly skillCardButtons = new Map<SkillId, HTMLButtonElement>();

  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapCtx: CanvasRenderingContext2D;
  private readonly balanceCanvas: HTMLCanvasElement;
  private readonly balanceCtx: CanvasRenderingContext2D;

  private readonly screenStack: ScreenId[] = ['landing'];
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
    this.landingEl = this.q('#screen-landing');
    this.setupEl = this.q('#screen-setup');
    this.skillsEl = this.q('#screen-skills');
    this.settingsEl = this.q('#screen-settings');
    this.pauseEl = this.q('#screen-pause');
    this.gameOverEl = this.q('#screen-gameover');
    this.touchController = new TouchController(this.root, () => this.actions.onActivateSkill());

    this.scoreValEl = this.q('#hud-score');
    this.timeValEl = this.q('#hud-time');
    this.modeBadgeEl = this.q('#hud-mode-badge');
    this.heatStarsEl = this.q('#hud-heat-stars');
    this.popupStackEl = this.q('#hud-popups');
    this.bustedBannerEl = this.q('#hud-busted-banner');
    this.bustedBarEl = this.q('#hud-busted-bar');
    this.extractionBannerEl = this.q('#hud-extraction-banner');
    this.healthBarEl = this.q('#hud-health-bar');
    this.healthPctEl = this.q('#hud-health-pct');
    this.speedNumEl = this.q('#hud-speed');
    this.driftBarEl = this.q('#hud-drift-bar');
    this.driftStatusEl = this.q('#hud-drift-status');
    this.balanceSubEl = this.q('#hud-balance-sub');

    this.hudSkillSlot = this.q('#hud-skill-slot') as HTMLButtonElement;
    this.hudSkillCdFill = this.q('#hud-skill-cd');
    this.hudSkillIcon = this.q('#hud-skill-icon');
    this.hudSkillName = this.q('#hud-skill-name');
    this.hudSkillBadge = this.q('#hud-skill-badge');

    this.mobileHealthBarEl = this.q('#m-health-bar');
    this.mobileHealthPctEl = this.q('#m-health-pct');
    this.mobileSpeedEl = this.q('#m-speed');
    this.mobileLeanEl = this.q('#m-lean');
    this.mobileDriftBarEl = this.q('#m-drift-bar');
    this.mobileDriftStatusEl = this.q('#m-drift-status');
    this.mobileControlsBoxEl = this.q('#settings-mobile-schemes');

    this.muteHudBtn = this.q('#btn-mute-hud') as HTMLButtonElement;
    this.muteSettingsBtn = this.q('#btn-mute-settings') as HTMLButtonElement;
    this.shakeSettingsBtn = this.q('#btn-shake-settings') as HTMLButtonElement;
    this.mutePauseBtn = this.q('#btn-mute-pause') as HTMLButtonElement;
    this.shakePauseBtn = this.q('#btn-shake-pause') as HTMLButtonElement;
    this.platformPauseBtn = this.q('#btn-platform-pause') as HTMLButtonElement;
    this.schemePauseBtn = this.q('#btn-scheme-pause') as HTMLButtonElement;
    this.bellHudBtn = this.q('#btn-bell-hud') as HTMLButtonElement;
    this.lookHudBtn = this.q('#btn-look-hud') as HTMLButtonElement;
    this.fullscreenHudBtn = this.q('#btn-fullscreen-hud') as HTMLButtonElement;
    this.fullscreenLandingBtn = this.q('#btn-fullscreen-landing') as HTMLButtonElement;
    this.fullscreenSettingsBtn = this.q('#btn-fullscreen-settings') as HTMLButtonElement;
    this.fullscreenPauseBtn = this.q('#btn-fullscreen-pause') as HTMLButtonElement;

    this.optPlatformPc = this.q('#opt-platform-pc') as HTMLButtonElement;
    this.optPlatformMobile = this.q('#opt-platform-mobile') as HTMLButtonElement;
    this.optSchemeJoystick = this.q('#opt-scheme-joystick') as HTMLButtonElement;
    this.optSchemeButtons = this.q('#opt-scheme-buttons') as HTMLButtonElement;

    this.optModeInfinite = this.q('#opt-mode-infinite') as HTMLButtonElement;
    this.optModeSurvival = this.q('#opt-mode-survival') as HTMLButtonElement;
    this.survivalTimerBox = this.q('#setup-survival-timers');

    for (const sec of [180, 300, 600] as SurvivalDurationSec[]) {
      this.timePresetButtons.set(sec, this.q(`#opt-time-${sec}`) as HTMLButtonElement);
    }
    for (const id of Object.keys(SKILLS_CATALOG) as SkillId[]) {
      this.skillCardButtons.set(id, this.q(`#opt-skill-${id}`) as HTMLButtonElement);
    }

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

  private renderSkillCardsHtml(): string {
    return (Object.keys(SKILLS_CATALOG) as SkillId[])
      .map((id) => {
        const s = SKILLS_CATALOG[id];
        return `
          <button type="button" class="skill-pick-card" id="opt-skill-${s.id}">
            <div class="skill-pick-top">
              <span class="skill-pick-icon">${s.icon}</span>
              <span class="skill-pick-name">${s.name}</span>
              <span class="skill-pick-cd">${s.cooldownLabel}</span>
            </div>
            <div class="skill-pick-desc">${s.shortDesc}</div>
          </button>
        `;
      })
      .join('');
  }

  private renderSkillsGuideHtml(): string {
    return (Object.keys(SKILLS_CATALOG) as SkillId[])
      .map((id) => {
        const s = SKILLS_CATALOG[id];
        return `
          <div class="feature-item">
            <strong>${s.icon} ${s.name} <span style="color:var(--text-muted); font-weight:600;">(${s.cooldownLabel})</span></strong>
            ${s.detailDesc}
          </div>
        `;
      })
      .join('');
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
              <span class="mode-tag" id="hud-mode-badge">INF</span>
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
          <div class="extraction-banner hidden" id="hud-extraction-banner">
            🏛️ REACH GOLDEN PAGODA SAFE ZONE!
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
            <span class="kbd">WASD</span> Drive · <span class="kbd">Space</span> Drift ·
            <span class="kbd">E</span> Skill · <span class="kbd">B</span> Bell · <span class="kbd">C</span> Look Back
          </div>
        </div>

        <div class="hud-bottom-right">
          <button type="button" class="panel skill-slot" id="hud-skill-slot" title="Activate Skill (E)">
            <div class="skill-cd-fill" id="hud-skill-cd"></div>
            <div class="skill-slot-inner">
              <span class="skill-slot-icon" id="hud-skill-icon">💥</span>
              <div class="skill-slot-text">
                <span class="skill-slot-name" id="hud-skill-name">Boom!</span>
                <span class="skill-slot-badge" id="hud-skill-badge">READY [E]</span>
              </div>
            </div>
          </button>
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
            <div class="bell-hint">Centered Radar · Gold = Shortcuts · [B] Bell</div>
          </div>
        </div>
      </div>

      <!-- 1. Landing Screen -->
      <div class="overlay" id="screen-landing" role="dialog" aria-modal="true">
        <div class="modal-card landing-card">
          <span class="badge">Yangon Street Chase · 3D Arcade</span>
          <h1 class="modal-title">SIKE-KAR DRIFT</h1>
          <p class="modal-sub">
            Pedal Myanmar's iconic off-balance three-wheeled sidecar through a bustling colonial town!
            Drift corners, leap toll gates, spill slowing tar, and outsmart patrol cruisers around the Golden Pagoda.
          </p>
          <div class="feature-list">
            <div class="feature-item">
              <strong>⚖️ Heavy Passenger Side</strong>
              The right-side sidecar leans &amp; pulls your steering rightward—feather left on straights or snap right!
            </div>
            <div class="feature-item">
              <strong>⚡ 5 Tactical Skills</strong>
              Equip Boom, Jump!, Time Trace, Tar Spill, or Invisible—and grab Laphet Yay tea to cut cooldowns 40%!
            </div>
            <div class="feature-item">
              <strong>⏱️ Infinite &amp; Survival</strong>
              Chase high scores endlessly in Infinite, or outlast a 3 / 5 / 10 min timer and extract at the Golden Pagoda!
            </div>
            <div class="feature-item">
              <strong>🚧 Dynamic Streets</strong>
              Smash crate barricades, time closing toll gate arms, launch off plank ramps, and slip down gold shortcut alleys!
            </div>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" id="btn-landing-play">▶ Play</button>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-secondary" id="btn-landing-skills">⚡ Skills Guide</button>
            <button type="button" class="btn btn-secondary" id="btn-landing-settings">⚙️ Settings</button>
            <button type="button" class="btn btn-secondary hidden" id="btn-fullscreen-landing">⛶ Fullscreen</button>
          </div>
        </div>
      </div>

      <!-- 2. Pre-Run Setup (Mode, Timer & Skill Loadout) -->
      <div class="overlay hidden" id="screen-setup" role="dialog" aria-modal="true">
        <div class="modal-card">
          <span class="badge">Pre-Run Loadout</span>
          <h2 class="modal-title" style="font-size: 28px;">Choose Mode &amp; Skill</h2>

          <div class="setup-box">
            <div class="setup-label">Game Mode</div>
            <div class="segmented-row" role="group" aria-label="Game Mode">
              <button type="button" class="seg-btn" id="opt-mode-infinite">♾️ Infinite Chase</button>
              <button type="button" class="seg-btn" id="opt-mode-survival">⏱️ Survival + Extract</button>
            </div>

            <div class="survival-timers hidden" id="setup-survival-timers">
              <div class="setup-label" style="margin-top: 10px;">
                Survive Timer (Reach Golden Pagoda at 0:00 to Win)
              </div>
              <div class="segmented-row three-col">
                <button type="button" class="seg-btn" id="opt-time-180">3 Min</button>
                <button type="button" class="seg-btn" id="opt-time-300">5 Min</button>
                <button type="button" class="seg-btn" id="opt-time-600">10 Min</button>
              </div>
            </div>
          </div>

          <div class="setup-box">
            <div class="setup-label">Select Active Skill (1 per run · Key E / Mobile Skill Button)</div>
            <div class="skill-pick-grid">
              ${this.renderSkillCardsHtml()}
            </div>
          </div>

          <div class="btn-row">
            <button type="button" class="btn btn-secondary" id="btn-setup-back">← Back</button>
            <button type="button" class="btn btn-primary" id="btn-start">🚀 Start Driving</button>
          </div>
        </div>
      </div>

      <!-- 3. Skills Guide Screen -->
      <div class="overlay hidden" id="screen-skills" role="dialog" aria-modal="true">
        <div class="modal-card">
          <span class="badge">Skill Arsenal</span>
          <h2 class="modal-title" style="font-size: 28px;">Sike-Kar Skills &amp; Tea</h2>
          <p class="modal-sub">
            Tip: Drinking <strong>🍵 Laphet Yay</strong> tea restores <strong>+25 HP</strong> and slashes your active skill cooldown by <strong>40%</strong>!
          </p>
          <div class="feature-list">
            ${this.renderSkillsGuideHtml()}
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" id="btn-skills-back">← Back to Home</button>
          </div>
        </div>
      </div>

      <!-- 4. Settings Screen -->
      <div class="overlay hidden" id="screen-settings" role="dialog" aria-modal="true">
        <div class="modal-card">
          <span class="badge">Controls &amp; Preferences</span>
          <h2 class="modal-title" style="font-size: 28px;">Settings</h2>

          <div class="setup-box">
            <div class="setup-label">Playing On</div>
            <div class="segmented-row" role="group" aria-label="Platform Mode">
              <button type="button" class="seg-btn" id="opt-platform-pc">🖥️ PC (Keyboard)</button>
              <button type="button" class="seg-btn" id="opt-platform-mobile">📱 Mobile (Touch)</button>
            </div>

            <div class="mobile-schemes-wrap hidden" id="settings-mobile-schemes">
              <div class="setup-label" style="margin-top: 10px;">Mobile Control Style</div>
              <div class="scheme-grid" role="group" aria-label="Mobile Control Style">
                <button type="button" class="scheme-card" id="opt-scheme-joystick">
                  <span class="scheme-title">🕹️ Virtual Joystick</span>
                  <span class="scheme-desc">Left: Analog Joystick · Right: Gas, Brake, Drift &amp; Skill</span>
                </button>
                <button type="button" class="scheme-card" id="opt-scheme-buttons">
                  <span class="scheme-title">🎛️ Classic Buttons</span>
                  <span class="scheme-desc">Left: Front ▲ / Back ▼ · Right: Turn ◀ ▶, Drift &amp; Skill</span>
                </button>
              </div>
            </div>
          </div>

          <div class="btn-row">
            <button type="button" class="btn btn-secondary" id="btn-mute-settings">Sound: ON</button>
            <button type="button" class="btn btn-secondary" id="btn-shake-settings">Screen Shake: ON</button>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-secondary hidden" id="btn-fullscreen-settings">Fullscreen: OFF</button>
            <button type="button" class="btn btn-primary" id="btn-settings-back">← Back to Home</button>
          </div>
        </div>
      </div>

      <!-- 5. Pause Overlay -->
      <div class="overlay hidden" id="screen-pause" role="dialog" aria-modal="true">
        <div class="modal-card">
          <span class="badge">Game Paused &amp; Settings</span>
          <h2 class="modal-title" style="font-size: 30px;">Take a Tea Break</h2>
          <p class="modal-sub">Switch control schemes, device mode, audio, or head back to the home screen.</p>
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
            <button type="button" class="btn btn-secondary" id="btn-home-pause">🏠 Back to Home</button>
          </div>
        </div>
      </div>

      <!-- 6. Game Over / Victory Overlay -->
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
            <button type="button" class="btn btn-secondary" id="btn-home-gameover">🏠 Back to Home</button>
          </div>
        </div>
      </div>

      ${TouchController.template()}
    `;
  }

  private bindEvents(): void {
    // Landing navigation
    this.q('#btn-landing-play').addEventListener('click', () => this.actions.onOpenSetup());
    this.q('#btn-landing-skills').addEventListener('click', () => this.actions.onOpenSkills());
    this.q('#btn-landing-settings').addEventListener('click', () => this.actions.onOpenSettings());

    // Setup navigation & choices
    this.q('#btn-setup-back').addEventListener('click', () => this.actions.onBackToLanding());
    this.q('#btn-start').addEventListener('click', () => this.actions.onStartGame());
    this.optModeInfinite.addEventListener('click', () => this.actions.onSetGameMode('infinite'));
    this.optModeSurvival.addEventListener('click', () => this.actions.onSetGameMode('survival'));
    for (const [sec, btn] of this.timePresetButtons.entries()) {
      btn.addEventListener('click', () => this.actions.onSetSurvivalDuration(sec));
    }
    for (const [id, btn] of this.skillCardButtons.entries()) {
      btn.addEventListener('click', () => this.actions.onSetSkill(id));
    }

    // Skills & Settings back buttons
    this.q('#btn-skills-back').addEventListener('click', () => this.actions.onBackToLanding());
    this.q('#btn-settings-back').addEventListener('click', () => this.actions.onBackToLanding());

    // Settings controls
    this.optPlatformPc.addEventListener('click', () => this.actions.onSetPlatformMode('pc'));
    this.optPlatformMobile.addEventListener('click', () => this.actions.onSetPlatformMode('mobile'));
    this.optSchemeJoystick.addEventListener('click', () =>
      this.actions.onSetMobileControlScheme('joystick'),
    );
    this.optSchemeButtons.addEventListener('click', () =>
      this.actions.onSetMobileControlScheme('buttons'),
    );
    this.muteSettingsBtn.addEventListener('click', () => this.actions.onToggleMute());
    this.shakeSettingsBtn.addEventListener('click', () => this.actions.onToggleReduceShake());

    // HUD & Pause / Game Over buttons
    this.q('#btn-resume').addEventListener('click', () => this.actions.onResumeGame());
    this.q('#btn-restart-pause').addEventListener('click', () => this.actions.onRestartGame());
    this.q('#btn-home-pause').addEventListener('click', () => this.actions.onBackToLanding());
    this.q('#btn-retry').addEventListener('click', () => this.actions.onRestartGame());
    this.q('#btn-home-gameover').addEventListener('click', () => this.actions.onBackToLanding());
    this.q('#btn-pause-hud').addEventListener('click', () => this.actions.onPauseGame());
    this.muteHudBtn.addEventListener('click', () => this.actions.onToggleMute());
    this.mutePauseBtn.addEventListener('click', () => this.actions.onToggleMute());
    this.shakePauseBtn.addEventListener('click', () => this.actions.onToggleReduceShake());
    this.hudSkillSlot.addEventListener('click', () => this.actions.onActivateSkill());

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

    // Mobile HUD utility buttons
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

    // Fullscreen buttons
    for (const btn of [
      this.fullscreenHudBtn,
      this.fullscreenLandingBtn,
      this.fullscreenSettingsBtn,
      this.fullscreenPauseBtn,
    ]) {
      btn.addEventListener('click', () => {
        void this.toggleFullscreen();
      });
    }
    document.addEventListener('fullscreenchange', () => this.syncFullscreenButtons());
    document.addEventListener('webkitfullscreenchange', () => this.syncFullscreenButtons());
    this.syncFullscreenButtons();

    // Keyboard navigation on overlays
    window.addEventListener('keydown', (e) => {
      const top = this.screenStack[this.screenStack.length - 1];
      if (top === 'hud') return;

      if (e.key === 'Enter' || e.key === ' ') {
        const active = document.activeElement as HTMLElement | null;
        if (active && active.tagName === 'BUTTON') {
          return;
        }
        if (top === 'landing') {
          e.preventDefault();
          this.actions.onOpenSetup();
        } else if (top === 'setup') {
          e.preventDefault();
          this.actions.onStartGame();
        } else if (top === 'gameover') {
          e.preventDefault();
          this.actions.onRestartGame();
        }
      } else if (
        top === 'pause' &&
        (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        const buttons = Array.from(this.pauseEl.querySelectorAll<HTMLButtonElement>('button:not(.hidden)'));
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

    this.bus.on('extractionChanged', ({ active, distMeters }) => {
      this.extractionBannerEl.classList.toggle('hidden', !active);
      if (active) {
        this.extractionBannerEl.textContent = `🏛️ REACH GOLDEN PAGODA SAFE ZONE! (${Math.round(distMeters)}m)`;
      }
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

    this.bus.on('skillChanged', (state: SkillHudState) => {
      this.hudSkillIcon.textContent = state.icon;
      this.hudSkillName.textContent = state.name;
      this.hudSkillBadge.textContent = state.badgeText;

      const cdFrac =
        state.activeRemaining > 0
          ? 0
          : state.maxCooldown > 0
            ? Math.min(1, state.cooldownRemaining / state.maxCooldown)
            : 0;
      this.hudSkillCdFill.style.height = `${Math.round(cdFrac * 100)}%`;

      this.hudSkillSlot.classList.toggle(
        'on-cd',
        state.cooldownRemaining > 0 && state.activeRemaining <= 0,
      );
      this.hudSkillSlot.classList.toggle('hl-rammed-boost', state.highlight === 'rammed_boost');
      this.hudSkillSlot.classList.toggle('hl-rammed-penalty', state.highlight === 'rammed_penalty');
      this.hudSkillSlot.classList.toggle('hl-active-toggle', state.highlight === 'active_toggle');

      this.touchController.updateSkillState(state);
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

      // Settings chooser state
      this.optPlatformPc.classList.toggle('active', !isMobile);
      this.optPlatformMobile.classList.toggle('active', isMobile);
      this.mobileControlsBoxEl.classList.toggle('hidden', !isMobile);
      this.optSchemeJoystick.classList.toggle('active', s.mobileControlScheme === 'joystick');
      this.optSchemeButtons.classList.toggle('active', s.mobileControlScheme === 'buttons');

      // Setup mode/timer/skill state
      this.optModeInfinite.classList.toggle('active', s.selectedMode === 'infinite');
      this.optModeSurvival.classList.toggle('active', s.selectedMode === 'survival');
      this.survivalTimerBox.classList.toggle('hidden', s.selectedMode !== 'survival');
      this.modeBadgeEl.textContent = s.selectedMode === 'survival' ? 'SURV' : 'INF';

      for (const [sec, btn] of this.timePresetButtons.entries()) {
        btn.classList.toggle('active', s.survivalDuration === sec);
      }
      for (const [id, btn] of this.skillCardButtons.entries()) {
        btn.classList.toggle('active', s.selectedSkill === id);
      }

      // Labels
      this.muteHudBtn.textContent = isMobile ? (s.muted ? '🔇' : '🔊') : s.muted ? '🔇 Muted' : '🔊 Sound';
      this.q('#btn-pause-hud').textContent = isMobile ? '⏸' : '⏸ Pause';
      this.muteSettingsBtn.textContent = s.muted ? 'Sound: OFF' : 'Sound: ON';
      this.shakeSettingsBtn.textContent = s.reduceShake ? 'Screen Shake: OFF' : 'Screen Shake: ON';
      this.mutePauseBtn.textContent = s.muted ? 'Sound: OFF' : 'Sound: ON';
      this.shakePauseBtn.textContent = s.reduceShake ? 'Screen Shake: OFF' : 'Screen Shake: ON';
      this.platformPauseBtn.textContent = isMobile ? 'Mode: Mobile Touch' : 'Mode: PC Keyboard';
      this.schemePauseBtn.textContent =
        s.mobileControlScheme === 'joystick'
          ? 'Mobile: Virtual Joystick'
          : 'Mobile: Classic Buttons';

      this.fullscreenLandingBtn.classList.toggle('hidden', !isMobile);
      this.fullscreenSettingsBtn.classList.toggle('hidden', !isMobile);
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
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
        else this.bus.emit('popup', { text: 'Fullscreen exit unsupported by browser', tone: 'gold' });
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
    this.fullscreenLandingBtn.textContent = active ? '🗗 Exit Fullscreen' : '⛶ Fullscreen';
    this.fullscreenSettingsBtn.textContent = active ? 'Fullscreen: ON' : 'Fullscreen: OFF';
    this.fullscreenPauseBtn.textContent = active ? 'Fullscreen: ON' : 'Fullscreen: OFF';
  }

  getTouchInput(): TouchInputSnapshot {
    return this.touchController.getSnapshot();
  }

  setGameState(state: GameState, summary?: GameSummaryStats): void {
    this.screenStack.length = 0;
    if (state === 'landing') this.screenStack.push('landing');
    else if (state === 'setup') this.screenStack.push('setup');
    else if (state === 'skills') this.screenStack.push('skills');
    else if (state === 'settings') this.screenStack.push('settings');
    else if (state === 'playing') this.screenStack.push('hud');
    else if (state === 'paused') this.screenStack.push('hud', 'pause');
    else if (state === 'gameover') {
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
    const badgeEl = this.q('#gameover-badge');
    const titleEl = this.q('#gameover-title');
    const subEl = this.q('#gameover-sub');
    if (summary.reason === 'survived') {
      badgeEl.textContent = 'Mission Complete';
      titleEl.textContent = '🏆 ESCAPED!';
      subEl.textContent = 'You outlasted the timer and reached the Golden Pagoda Safe Zone!';
    } else if (summary.reason === 'busted') {
      badgeEl.textContent = 'Chase Ended';
      titleEl.textContent = 'BUSTED!';
      subEl.textContent = 'Police cruisers boxed in your Sike-Kar before you could pedal clear.';
    } else {
      badgeEl.textContent = 'Chase Ended';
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
    this.landingEl.classList.toggle('hidden', !has('landing'));
    this.setupEl.classList.toggle('hidden', !has('setup'));
    this.skillsEl.classList.toggle('hidden', !has('skills'));
    this.settingsEl.classList.toggle('hidden', !has('settings'));
    this.pauseEl.classList.toggle('hidden', !has('pause'));
    this.gameOverEl.classList.toggle('hidden', !has('gameover'));

    if (top === 'landing') (this.q('#btn-landing-play') as HTMLButtonElement).focus();
    else if (top === 'setup') (this.q('#btn-start') as HTMLButtonElement).focus();
    else if (top === 'skills') (this.q('#btn-skills-back') as HTMLButtonElement).focus();
    else if (top === 'settings') (this.q('#btn-settings-back') as HTMLButtonElement).focus();
    else if (top === 'pause') (this.q('#btn-resume') as HTMLButtonElement).focus();
    else if (top === 'gameover') (this.q('#btn-retry') as HTMLButtonElement).focus();
  }

  resetScoreDisplay(): void {
    this.score = 0;
    this.scoreValEl.textContent = '0';
    this.timeValEl.textContent = '0:00';
    this.popupStackEl.innerHTML = '';
    this.extractionBannerEl.classList.add('hidden');
  }

  updateLiveWidgets(
    speedMs: number,
    displayClockSec: number,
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
    this.timeValEl.textContent = this.formatTime(displayClockSec);

    this.drawBalanceIndicator(rollAngle);
    this.drawCenteredRadar(playerX, playerZ, playerYaw, world, cops);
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

  /** Sike-Kar-Centered Rotating Heading-Up Radar */
  private drawCenteredRadar(
    px: number,
    pz: number,
    pyaw: number,
    world: TownWorld,
    cops: PoliceUnit[],
  ): void {
    const ctx = this.minimapCtx;
    const size = this.minimapCanvas.width;
    const half = size * 0.5;
    const viewRadiusMeters = 115;
    const scale = half / viewRadiusMeters;

    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 1, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#181410';
    ctx.fillRect(0, 0, size, size);

    // Rotate world around centered Sike-Kar so Sike-Kar always points UP
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(pyaw);

    // World outer border
    const lim = WORLD_HALF_SIZE;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect((-lim - px) * scale, (-lim - pz) * scale, lim * 2 * scale, lim * 2 * scale);

    // Expanded 7x7 avenue grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 5;
    for (const c of AVENUE_COORDS) {
      const rx = (c - px) * scale;
      const rz = (c - pz) * scale;
      ctx.beginPath();
      ctx.moveTo(rx, (-lim - pz) * scale);
      ctx.lineTo(rx, (lim - pz) * scale);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo((-lim - px) * scale, rz);
      ctx.lineTo((lim - px) * scale, rz);
      ctx.stroke();
    }

    // Gold shortcut alleys
    ctx.strokeStyle = 'rgba(245, 185, 66, 0.8)';
    ctx.lineWidth = 2.2;
    for (const a of world.alleyLines) {
      ctx.beginPath();
      ctx.moveTo((a.x1 - px) * scale, (a.z1 - pz) * scale);
      ctx.lineTo((a.x2 - px) * scale, (a.z2 - pz) * scale);
      ctx.stroke();
    }

    // Toll gates (red when closed, green when open)
    ctx.lineWidth = 2.5;
    for (const gate of world.tollGates) {
      ctx.strokeStyle = gate.isClosed ? '#ff4444' : '#22c55e';
      const gx = (gate.x - px) * scale;
      const gz = (gate.z - pz) * scale;
      ctx.beginPath();
      if (gate.spanAxis === 'x') {
        ctx.moveTo(gx - 5 * scale, gz);
        ctx.lineTo(gx + 5 * scale, gz);
      } else {
        ctx.moveTo(gx, gz - 5 * scale);
        ctx.lineTo(gx, gz + 5 * scale);
      }
      ctx.stroke();
    }

    // Active Tar puddles
    ctx.fillStyle = '#9333ea';
    for (const p of world.tarPuddles) {
      ctx.beginPath();
      ctx.arc((p.x - px) * scale, (p.z - pz) * scale, Math.max(2.2, p.radius * scale), 0, Math.PI * 2);
      ctx.fill();
    }

    // Central Golden Pagoda
    ctx.fillStyle = '#f5b942';
    ctx.beginPath();
    ctx.arc(-px * scale, -pz * scale, 14 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Survival Extraction Zone ring
    if (world.isExtractionActive()) {
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(
        (world.extractionPos.x - px) * scale,
        (world.extractionPos.z - pz) * scale,
        8.5 * scale,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    }

    // Active Laphet Yay tea pickups
    ctx.fillStyle = '#34d399';
    for (const pk of world.pickups) {
      if (!pk.active) continue;
      ctx.beginPath();
      ctx.arc((pk.pos.x - px) * scale, (pk.pos.z - pz) * scale, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Police cruisers
    const flash = Math.floor(performance.now() / 220) % 2 === 0;
    for (const cop of cops) {
      ctx.fillStyle = cop.stunTimer > 0 ? '#9ca3af' : flash ? '#ff3b4a' : '#3888ff';
      ctx.beginPath();
      ctx.arc((cop.pos.x - px) * scale, (cop.pos.z - pz) * scale, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore(); // undo world rotation

    // Fixed centered Sike-Kar arrow pointing straight UP
    ctx.fillStyle = '#ffe07d';
    ctx.beginPath();
    ctx.moveTo(half, half - 7);
    ctx.lineTo(half + 4.8, half + 5);
    ctx.lineTo(half - 4.8, half + 5);
    ctx.closePath();
    ctx.fill();

    // Rim indicator pointing toward Pagoda or active Extraction Zone if outside radar view
    const targetX = world.isExtractionActive() ? world.extractionPos.x : 0;
    const targetZ = world.isExtractionActive() ? world.extractionPos.z : 0;
    const dx = targetX - px;
    const dz = targetZ - pz;
    if (Math.hypot(dx, dz) * scale > half - 10) {
      const cos = Math.cos(pyaw);
      const sin = Math.sin(pyaw);
      const rx = dx * cos - dz * sin;
      const rz = dx * sin + dz * cos;
      const ang = Math.atan2(rz, rx);
      const pinR = half - 8;
      const pinX = half + Math.cos(ang) * pinR;
      const pinY = half + Math.sin(ang) * pinR;

      ctx.save();
      ctx.translate(pinX, pinY);
      ctx.rotate(ang);
      ctx.fillStyle = world.isExtractionActive() ? '#34d399' : '#ffe07d';
      ctx.beginPath();
      ctx.moveTo(5, 0);
      ctx.lineTo(-4, -4);
      ctx.lineTo(-4, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore(); // undo circle clip
  }

  private formatTime(sec: number): string {
    const total = Math.max(0, Math.floor(sec));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }
}
