import {
  EventBus,
  FareHudState,
  GameMode,
  GameOverReason,
  GameSettings,
  GameState,
  ITEMS_CATALOG,
  ItemHudState,
  ItemId,
  MobileControlScheme,
  PlatformMode,
  RadarObjectiveMarker,
  RemoteNameplateData,
  RivalRadarMarker,
  SKILLS_CATALOG,
  SessionMode,
  SkillHudState,
  SkillId,
  SurvivalDurationSec,
  WORLD_HALF_SIZE,
} from '../types';
import {
  FARE_TARGET_OPTIONS,
  FareTarget,
  MatchEndReason,
  MatchStanding,
  PlayerRaceState,
  RoomSnapshot,
  SIKE_KAR_COLORS,
  getColorOption,
} from '../shared/protocol';
import { AVENUE_COORDS, TownWorld } from '../world/TownWorld';
import { PoliceUnit } from '../entities/PoliceManager';
import { TouchController, TouchInputSnapshot } from './TouchController';

export interface GameSummaryStats {
  score: number;
  survivalTime: number;
  bestDrift: number;
  copsJuked: number;
  peakHeat: number;
  faresDone: number;
  faresRequired: number;
  mode: GameMode;
  reason: GameOverReason;
  isMultiplayer?: boolean;
  mpReason?: MatchEndReason;
  mpWinnerId?: string;
  mpLocalPlayerId?: string | null;
  mpStandings?: MatchStanding[];
  mpTargetFares?: number;
}

export interface CopHpBarData {
  id: number;
  x: number;
  y: number;
  pct: number;
  stunned: boolean;
}

export interface UIActions {
  onOpenSetup: () => void;
  onOpenMultiplayer: () => void;
  onOpenGuide: () => void;
  onCloseGuide: () => void;
  onOpenSettings: () => void;
  onCloseSettings: () => void;
  onOpenPauseSettings: () => void;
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
  onUseItem: () => void;
  onInteract: () => void;
  onRingBell: () => void;
  onHostRoom: (name: string) => void;
  onJoinRoom: (code: string, name: string) => void;
  onLeaveMpRoom: () => void;
  onUpdateMpName: (name: string) => void;
  onSelectMpColor: (colorId: string) => void;
  onSelectMpSkill: (skillId: SkillId) => void;
  onToggleMpReady: () => void;
  onSetFareTarget: (fareTarget: FareTarget) => void;
  onStartMpMatch: () => void;
  onBackToMpLobby: () => void;
}

const SVG_VOLUME_ON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4zm12.5 3a4.5 4.5 0 0 0-2.5-4.03v8.05A4.49 4.49 0 0 0 16.5 12z"/></svg>`;
const SVG_VOLUME_OFF = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4zm14.3 3l2.1-2.1-1.4-1.4L16.9 10.6 14.8 8.5l-1.4 1.4 2.1 2.1-2.1 2.1 1.4 1.4 2.1-2.1 2.1 2.1 1.4-1.4-2.1-2.1z"/></svg>`;
const SVG_PAUSE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>`;
const SVG_FULLSCREEN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5v2H6v3H4zm14-3h-3V4h5v5h-2V6zM6 15v3h3v2H4v-5h2zm12 3v-3h2v5h-5v-2h3z"/></svg>`;
const SVG_EXIT_FULLSCREEN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4V7h3V4h2zm6 0h2v3h3v2h-5V4zM4 15h5v5H7v-3H4v-2zm11 0h5v2h-3v3h-2v-5z"/></svg>`;

export class UIManager {
  private readonly root: HTMLElement;
  private readonly hudEl: HTMLElement;
  private readonly landingEl: HTMLElement;
  private readonly setupEl: HTMLElement;
  private readonly mpEntryEl: HTMLElement;
  private readonly mpLobbyEl: HTMLElement;
  private readonly guideEl: HTMLElement;
  private readonly settingsEl: HTMLElement;
  private readonly pauseEl: HTMLElement;
  private readonly gameOverEl: HTMLElement;
  private readonly touchController: TouchController;

  private readonly scoreValEl: HTMLElement;
  private readonly scoreDeltaEl: HTMLElement;
  private readonly timeValEl: HTMLElement;
  private readonly modeBadgeEl: HTMLElement;
  private readonly heatStarsEl: HTMLElement;
  private readonly healthBarEl: HTMLElement;
  private readonly healthPctEl: HTMLElement;
  private readonly farePillEl: HTMLElement;
  private readonly fareTextEl: HTMLElement;
  private readonly fareDwellEl: HTMLElement;

  private readonly graceBannerEl: HTMLElement;
  private readonly extractionBannerEl: HTMLElement;
  private readonly perimeterBannerEl: HTMLElement;
  private readonly repairBannerEl: HTMLElement;
  private readonly repairBarEl: HTMLElement;
  private readonly bustedBannerEl: HTMLElement;
  private readonly bustedBarEl: HTMLElement;
  private readonly popupStackEl: HTMLElement;
  private readonly driftCalloutEl: HTMLElement;
  private readonly dcComboEl: HTMLElement;
  private readonly dcRankEl: HTMLElement;
  private readonly dcPtsEl: HTMLElement;

  private readonly speedNumEl: HTMLElement;
  private readonly driftBarEl: HTMLElement;
  private readonly driftStatusEl: HTMLElement;
  private readonly balanceSubEl: HTMLElement;

  // Desktop item & skill slots
  private readonly hudItemSlot: HTMLButtonElement;
  private readonly hudItemImg: HTMLImageElement;
  private readonly hudItemCount: HTMLElement;
  private readonly hudItemEmpty: HTMLElement;
  private readonly hudSkillSlot: HTMLButtonElement;
  private readonly hudSkillCdFill: HTMLElement;
  private readonly hudSkillImg: HTMLImageElement;
  private readonly hudSkillBadge: HTMLElement;
  private readonly hudInteractBtn: HTMLButtonElement;
  private readonly hudInteractLabel: HTMLElement;

  // Overlay projection layers
  private readonly copHpLayerEl: HTMLElement;
  private readonly mpNameplateLayerEl: HTMLElement;
  private readonly floatingLayerEl: HTMLElement;
  private readonly copBarPool = new Map<number, HTMLElement>();
  private readonly nameplatePool = new Map<string, HTMLElement>();

  // Mobile strip HP mirror
  private readonly mobileHealthBarEl: HTMLElement;
  private readonly mobileHealthPctEl: HTMLElement;

  private readonly bellBtn: HTMLButtonElement;
  private readonly rearViewBtn: HTMLButtonElement;
  private readonly hudMuteBtn: HTMLButtonElement;
  private readonly hudPauseBtn: HTMLButtonElement;
  private readonly hudFullscreenBtn: HTMLButtonElement;

  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapCtx: CanvasRenderingContext2D;

  // Dynamic screen buttons/elements
  private readonly platformBtns = new Map<PlatformMode, HTMLButtonElement[]>();
  private readonly schemeBtns = new Map<MobileControlScheme, HTMLButtonElement[]>();
  private readonly modeBtns = new Map<GameMode, HTMLButtonElement>();
  private readonly durationBtns = new Map<SurvivalDurationSec, HTMLButtonElement>();
  private readonly durationRowEl: HTMLElement;
  private readonly skillSelectBtns = new Map<SkillId, HTMLButtonElement>();
  private readonly setupSkillCaptionEl: HTMLElement;
  private readonly landingSchemeWrap: HTMLElement;
  private readonly settingsSchemeBlock: HTMLElement;
  private readonly muteToggleBtn: HTMLButtonElement;
  private readonly shakeToggleBtn: HTMLButtonElement;

  // Multiplayer DOM refs
  private readonly mpNameInput: HTMLInputElement;
  private readonly mpCodeInput: HTMLInputElement;
  private readonly mpHostBtn: HTMLButtonElement;
  private readonly mpJoinBtn: HTMLButtonElement;
  private readonly mpEntryErrorEl: HTMLElement;
  private readonly mpEntryStatusEl: HTMLElement;
  private readonly mpLobbyCodeEl: HTMLElement;
  private readonly mpCopyLinkBtn: HTMLButtonElement;
  private readonly mpLobbyCountEl: HTMLElement;
  private readonly mpLobbyRosterEl: HTMLElement;
  private readonly mpLobbyNoticeEl: HTMLElement;
  private readonly mpColorBtns = new Map<string, HTMLButtonElement>();
  private readonly mpSkillBtns = new Map<SkillId, HTMLButtonElement>();
  private readonly mpFareBtns = new Map<FareTarget, HTMLButtonElement>();
  private readonly mpFareHostWrapEl: HTMLElement;
  private readonly mpFareReadonlyEl: HTMLElement;
  private readonly mpReadyBtn: HTMLButtonElement;
  private readonly mpStartBtn: HTMLButtonElement;
  private readonly mpLobbyHintEl: HTMLElement;
  private readonly mpLobbyNameInput: HTMLInputElement;

  // Pause mode toggle refs
  private readonly pauseKickerEl: HTMLElement;
  private readonly pauseTitleEl: HTMLElement;
  private readonly pauseRestartBtn: HTMLButtonElement;
  private readonly pauseGuideBtn: HTMLButtonElement;
  private readonly pauseSettingsBtn: HTMLButtonElement;
  private readonly pauseHomeBtn: HTMLButtonElement;
  private readonly mpScoreboardEl: HTMLElement;
  private readonly mpRespawnBannerEl: HTMLElement;
  private readonly goMpStandingsEl: HTMLElement;
  private readonly goRetryBtn: HTMLButtonElement;
  private readonly goHomeBtn: HTMLButtonElement;

  // Mobile landscape gate & fullscreen prompt refs
  private readonly mobileFullscreenPromptEl: HTMLElement;
  private readonly mobileFsEnterBtn: HTMLButtonElement;
  private readonly mobileFsDismissBtn: HTMLButtonElement;
  private readonly mobileLandscapeGateEl: HTMLElement;
  private readonly mobileGateFsBtn: HTMLButtonElement;
  private readonly mobileGateFallbackNoteEl: HTMLElement;

  private currentSettings: GameSettings | null = null;
  private currentState: GameState = 'landing';
  private sessionMode: SessionMode = 'solo';
  private mpFareTarget: FareTarget = 5;
  private mobileGateOpen = false;
  private fullscreenPromptDismissed = false;
  private mobileGateFallbackTimer: number | undefined;
  private orientationPromptTimer: number | undefined;
  private copyResetTimer: number | undefined;
  private displayedScore = 0;
  private targetScore = 0;
  private scoreDeltaTimeout: number | undefined;
  private driftCashTimeout: number | undefined;
  private driftCashLockUntil = 0;
  private activeGuideTab: 'modes' | 'skills' | 'items' = 'modes';

  constructor(
    root: HTMLElement,
    private readonly bus: EventBus,
    private readonly actions: UIActions,
  ) {
    this.root = root;
    this.root.innerHTML = this.buildMarkup();

    this.hudEl = this.q('#hud');
    this.landingEl = this.q('#screen-landing');
    this.setupEl = this.q('#screen-setup');
    this.mpEntryEl = this.q('#screen-mp-entry');
    this.mpLobbyEl = this.q('#screen-mp-lobby');
    this.guideEl = this.q('#screen-guide');
    this.settingsEl = this.q('#screen-settings');
    this.pauseEl = this.q('#screen-pause');
    this.gameOverEl = this.q('#screen-gameover');

    this.touchController = new TouchController(
      this.root,
      () => this.actions.onActivateSkill(),
      () => this.actions.onUseItem(),
    );

    this.scoreValEl = this.q('#hud-score');
    this.scoreDeltaEl = this.q('#hud-score-delta');
    this.timeValEl = this.q('#hud-time');
    this.modeBadgeEl = this.q('#hud-mode-badge');
    this.heatStarsEl = this.q('#hud-heat-stars');
    this.healthBarEl = this.q('#hud-health-bar');
    this.healthPctEl = this.q('#hud-health-pct');
    this.farePillEl = this.q('#hud-fare-pill');
    this.fareTextEl = this.q('#hud-fare-text');
    this.fareDwellEl = this.q('#hud-fare-dwell');

    this.graceBannerEl = this.q('#grace-banner');
    this.extractionBannerEl = this.q('#extraction-banner');
    this.perimeterBannerEl = this.q('#perimeter-banner');
    this.repairBannerEl = this.q('#repair-banner');
    this.repairBarEl = this.q('#repair-bar');
    this.bustedBannerEl = this.q('#busted-banner');
    this.bustedBarEl = this.q('#busted-bar');
    this.popupStackEl = this.q('#popup-stack');
    this.driftCalloutEl = this.q('#drift-callout');
    this.dcComboEl = this.q('#dc-combo');
    this.dcRankEl = this.q('#dc-rank');
    this.dcPtsEl = this.q('#dc-pts');

    this.speedNumEl = this.q('#hud-speed');
    this.driftBarEl = this.q('#hud-drift-bar');
    this.driftStatusEl = this.q('#hud-drift-status');
    this.balanceSubEl = this.q('#hud-balance-sub');

    this.hudItemSlot = this.q('#hud-item-slot') as HTMLButtonElement;
    this.hudItemImg = this.q('#hud-item-img') as HTMLImageElement;
    this.hudItemCount = this.q('#hud-item-count');
    this.hudItemEmpty = this.q('#hud-item-empty');

    this.hudSkillSlot = this.q('#hud-skill-slot') as HTMLButtonElement;
    this.hudSkillCdFill = this.q('#hud-skill-cd-fill');
    this.hudSkillImg = this.q('#hud-skill-img') as HTMLImageElement;
    this.hudSkillBadge = this.q('#hud-skill-badge');
    this.hudInteractBtn = this.q('#hud-interact-btn') as HTMLButtonElement;
    this.hudInteractLabel = this.q('#hud-interact-label');

    this.copHpLayerEl = this.q('#cop-hp-layer');
    this.mpNameplateLayerEl = this.q('#mp-nameplate-layer');
    this.floatingLayerEl = this.q('#floating-numbers');

    this.mobileHealthBarEl = this.q('#m-health-bar');
    this.mobileHealthPctEl = this.q('#m-health-pct');

    this.bellBtn = this.q('#btn-bell') as HTMLButtonElement;
    this.rearViewBtn = this.q('#btn-rearview') as HTMLButtonElement;
    this.hudMuteBtn = this.q('#btn-hud-mute') as HTMLButtonElement;
    this.hudPauseBtn = this.q('#btn-hud-pause') as HTMLButtonElement;
    this.hudFullscreenBtn = this.q('#btn-hud-fullscreen') as HTMLButtonElement;

    this.minimapCanvas = this.q('#minimap') as HTMLCanvasElement;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;

    this.durationRowEl = this.q('#setup-duration-row');
    this.setupSkillCaptionEl = this.q('#setup-skill-caption');
    this.landingSchemeWrap = this.q('#landing-scheme-wrap');
    this.settingsSchemeBlock = this.q('#settings-scheme-block');
    this.muteToggleBtn = this.q('#btn-setting-mute') as HTMLButtonElement;
    this.shakeToggleBtn = this.q('#btn-setting-shake') as HTMLButtonElement;

    this.mpNameInput = this.q('#mp-name-input') as HTMLInputElement;
    this.mpCodeInput = this.q('#mp-code-input') as HTMLInputElement;
    this.mpHostBtn = this.q('#btn-mp-host') as HTMLButtonElement;
    this.mpJoinBtn = this.q('#btn-mp-join') as HTMLButtonElement;
    this.mpEntryErrorEl = this.q('#mp-entry-error');
    this.mpEntryStatusEl = this.q('#mp-entry-status');
    this.mpLobbyCodeEl = this.q('#mp-lobby-code');
    this.mpCopyLinkBtn = this.q('#btn-mp-copy-link') as HTMLButtonElement;
    this.mpLobbyCountEl = this.q('#mp-lobby-count');
    this.mpLobbyRosterEl = this.q('#mp-lobby-roster');
    this.mpLobbyNoticeEl = this.q('#mp-lobby-notice');
    this.mpFareHostWrapEl = this.q('#mp-fare-host-wrap');
    this.mpFareReadonlyEl = this.q('#mp-fare-readonly');
    this.mpReadyBtn = this.q('#btn-mp-ready') as HTMLButtonElement;
    this.mpStartBtn = this.q('#btn-mp-start') as HTMLButtonElement;
    this.mpLobbyHintEl = this.q('#mp-lobby-hint');
    this.mpLobbyNameInput = this.q('#mp-lobby-name-input') as HTMLInputElement;

    this.pauseKickerEl = this.q('#pause-kicker');
    this.pauseTitleEl = this.q('#pause-title');
    this.pauseRestartBtn = this.q('#btn-pause-restart') as HTMLButtonElement;
    this.pauseGuideBtn = this.q('#btn-pause-guide') as HTMLButtonElement;
    this.pauseSettingsBtn = this.q('#btn-pause-settings') as HTMLButtonElement;
    this.pauseHomeBtn = this.q('#btn-pause-home') as HTMLButtonElement;
    this.mpScoreboardEl = this.q('#mp-scoreboard');
    this.mpRespawnBannerEl = this.q('#mp-respawn-banner');
    this.goMpStandingsEl = this.q('#go-mp-standings');
    this.goRetryBtn = this.q('#btn-go-retry') as HTMLButtonElement;
    this.goHomeBtn = this.q('#btn-go-home') as HTMLButtonElement;

    this.mobileFullscreenPromptEl = this.q('#mobile-fullscreen-prompt');
    this.mobileFsEnterBtn = this.q('#btn-mobile-fs-enter') as HTMLButtonElement;
    this.mobileFsDismissBtn = this.q('#btn-mobile-fs-dismiss') as HTMLButtonElement;
    this.mobileLandscapeGateEl = this.q('#mobile-landscape-gate');
    this.mobileGateFsBtn = this.q('#btn-mobile-gate-fs') as HTMLButtonElement;
    this.mobileGateFallbackNoteEl = this.q('#mlg-fallback-note');

    this.collectChoiceButtons();
    this.bindUIEvents();
    this.subscribeBus();
    this.syncFullscreenButton();
  }

  private q(sel: string): HTMLElement {
    const el = this.root.querySelector<HTMLElement>(sel);
    if (!el) throw new Error(`Missing UI element: ${sel}`);
    return el;
  }

  private buildMarkup(): string {
    const heatIconsHtml = Array.from({ length: 5 }, () => {
      return `<img class="heat-pip" src="/assets/ui/heat-badge.webp" alt="" />`;
    }).join('');

    const skillButtonsHtml = (Object.keys(SKILLS_CATALOG) as SkillId[])
      .map((id) => {
        const s = SKILLS_CATALOG[id];
        return `
          <button type="button" class="skill-pick-btn" data-skill="${s.id}" aria-label="${s.name}">
            <div class="medallion-frame" data-skill="${s.id}">
              <img class="skill-pick-img" src="${s.icon}" alt="${s.name}" />
            </div>
            <span class="skill-pick-title">${s.name}</span>
          </button>
        `;
      })
      .join('');

    const guideSkillsHtml = (Object.keys(SKILLS_CATALOG) as SkillId[])
      .map((id) => {
        const s = SKILLS_CATALOG[id];
        return `
          <div class="guide-row-item">
            <div class="guide-thumb-wrap" data-skill="${s.id}">
              <img class="guide-thumb" src="${s.icon}" alt="${s.name}" />
            </div>
            <div class="guide-row-copy">
              <div class="guide-row-head">
                <strong>${s.name}</strong>
                <span class="guide-tag">${s.cooldownLabel}</span>
              </div>
              <p>${s.detailDesc}</p>
            </div>
          </div>
        `;
      })
      .join('');

    const guideItemsHtml = (Object.keys(ITEMS_CATALOG) as ItemId[])
      .map((id) => {
        const it = ITEMS_CATALOG[id];
        return `
          <div class="guide-row-item">
            <div class="guide-thumb-wrap" data-item="${it.id}">
              <img class="guide-thumb" src="${it.icon}" alt="${it.name}" />
            </div>
            <div class="guide-row-copy">
              <div class="guide-row-head">
                <strong>${it.name}</strong>
                <span class="guide-tag">×${it.maxAmmo}</span>
              </div>
              <p>${it.shortDesc}</p>
            </div>
          </div>
        `;
      })
      .join('');

    const mpColorButtonsHtml = SIKE_KAR_COLORS.map(
      (c) => `
        <button type="button" class="mp-swatch-btn" data-mp-color="${c.id}" aria-label="${c.label}" title="${c.label}">
          <span class="mp-swatch-chip" style="background-color: ${c.cssHex}"></span>
          <span class="mp-swatch-name">${c.label}</span>
        </button>
      `,
    ).join('');

    const mpSkillButtonsHtml = (Object.keys(SKILLS_CATALOG) as SkillId[])
      .map((id) => {
        const s = SKILLS_CATALOG[id];
        return `
          <button type="button" class="mp-skill-pill" data-mp-skill="${s.id}" title="${s.shortDesc}">
            <img src="${s.icon}" alt="${s.name}" />
            <span>${s.name}</span>
          </button>
        `;
      })
      .join('');

    const mpFareButtonsHtml = FARE_TARGET_OPTIONS.map(
      (n) => `<button type="button" class="dur-btn mp-fare-btn" data-mp-fare="${n}">${n} FARES</button>`,
    ).join('');

    return `
      <!-- Projected 3D->2D layers behind HUD chrome -->
      <div class="cop-hp-layer hidden" id="cop-hp-layer"></div>
      <div class="mp-nameplate-layer hidden" id="mp-nameplate-layer"></div>
      <div class="floating-numbers hidden" id="floating-numbers"></div>

      <!-- In-Game HUD -->
      <div class="hud hidden" id="hud">
        <!-- Top Left: Score, Heat & HP -->
        <div class="hud-top-left">
          <div class="score-block">
            <span class="score-label">SCORE</span>
            <div class="score-line">
              <span class="score-num" id="hud-score">0</span>
              <span class="score-delta" id="hud-score-delta"></span>
            </div>
          </div>

          <div class="heat-row" id="hud-heat-stars" title="Heat Level">${heatIconsHtml}</div>

          <div class="hp-meter desktop-only">
            <span class="hp-tag">HP</span>
            <div class="hp-track"><div class="hp-fill" id="hud-health-bar"></div></div>
            <span class="hp-num" id="hud-health-pct">100</span>
          </div>

          <div class="hp-meter mobile-only-flex">
            <span class="hp-tag">HP</span>
            <div class="hp-track"><div class="hp-fill" id="m-health-bar"></div></div>
            <span class="hp-num" id="m-health-pct">100</span>
          </div>

          <div class="mp-scoreboard hidden" id="mp-scoreboard"></div>
        </div>

        <!-- Top Center: Big Clock, Fare Objective & Dynamic Banners -->
        <div class="hud-top-center">
          <div class="center-clock-strip">
            <span class="hud-mode-tag" id="hud-mode-badge">SURVIVAL</span>
            <span class="center-clock-val" id="hud-time">01:00</span>
          </div>

          <div class="fare-strip" id="hud-fare-pill">
            <img class="fare-icon" src="/assets/ui/passenger.webp" alt="" />
            <span class="fare-text" id="hud-fare-text">PICKUP PASSENGER</span>
            <div class="fare-dwell-track">
              <div class="fare-dwell-fill" id="hud-fare-dwell"></div>
            </div>
          </div>

          <div class="center-banner grace hidden" id="grace-banner">PRESS ANY DRIVE KEY TO START</div>
          <div class="center-banner extraction hidden" id="extraction-banner">EXTRACT AT PAGODA</div>
          <div class="center-banner perimeter hidden" id="perimeter-banner">RETURN TO TOWN! 5.0s</div>

          <div class="center-banner repair hidden" id="repair-banner">
            <img class="repair-icon" src="/assets/ui/repair-wrench.webp" alt="" />
            <span>REPAIRING</span>
            <div class="repair-track"><div class="repair-fill" id="repair-bar"></div></div>
          </div>

          <div class="busted-banner hidden" id="busted-banner">
            <span class="busted-title">BEING BUSTED!</span>
            <div class="busted-track"><div class="busted-fill" id="busted-bar"></div></div>
          </div>

          <div class="center-banner mp-respawn hidden" id="mp-respawn-banner">
            WRECKED — RESPAWNING IN 3.0s
          </div>
        </div>

        <!-- Left-Side Event Feed (clear of forward center road) -->
        <div class="popup-stack" id="popup-stack"></div>

        <!-- Left-Side Fighting-Game Drift Callout & Combo Counter -->
        <div class="drift-callout hidden" id="drift-callout" data-tier="0">
          <div class="dc-combo hidden" id="dc-combo">2× COMBO</div>
          <div class="dc-rank hidden" id="dc-rank">NICE DRIFT!</div>
          <div class="dc-pts" id="dc-pts">+0</div>
        </div>

        <!-- Top Right: Compact Utility Buttons + Centered Rotating Radar -->
        <div class="hud-top-right">
          <div class="hud-util-row">
            <button type="button" class="util-btn" id="btn-bell" title="Ring Bell (B)">
              <img src="/assets/ui/bell.webp" alt="Bell" />
            </button>
            <button type="button" class="util-btn" id="btn-rearview" title="Look Back (C)">
              <img src="/assets/ui/rearview.webp" alt="Rear" />
            </button>
            <button type="button" class="util-btn mobile-only-inline" id="btn-hud-fullscreen" title="Fullscreen">
              ${SVG_FULLSCREEN}
            </button>
            <button type="button" class="util-btn" id="btn-hud-mute" title="Mute Sound (M)">
              ${SVG_VOLUME_ON}
            </button>
            <button type="button" class="util-btn" id="btn-hud-pause" title="Pause (Esc)">
              ${SVG_PAUSE}
            </button>
          </div>

          <div class="radar-frame">
            <canvas id="minimap" width="156" height="156"></canvas>
          </div>
        </div>

        <!-- Interact Prompt (Desktop always visible dimmed, Mobile shown when in zone) -->
        <button type="button" class="hud-interact-btn" id="hud-interact-btn" title="Pickup / Dropoff Passenger (F)">
          <span class="interact-key">F</span>
          <span class="interact-label" id="hud-interact-label">INTERACT</span>
        </button>

        <!-- Bottom Right (Desktop): Item + Skill Slots + Speed/Drift Readout -->
        <div class="hud-bottom-right desktop-only">
          <div class="desktop-abilities">
            <button type="button" class="ability-slot item-slot disabled" id="hud-item-slot" title="Use Road Item (Q)">
              <img class="slot-img hidden" id="hud-item-img" src="" alt="" />
              <span class="slot-empty" id="hud-item-empty">NO ITEM</span>
              <span class="slot-badge hidden" id="hud-item-count">×0</span>
              <span class="slot-key">Q</span>
            </button>

            <button type="button" class="ability-slot skill-slot" id="hud-skill-slot" data-skill="boom" title="Activate Skill (E)">
              <div class="slot-cd-fill" id="hud-skill-cd-fill"></div>
              <img class="slot-img" id="hud-skill-img" src="/assets/skills/boom.webp" alt="" />
              <span class="slot-timer hidden" id="hud-skill-badge"></span>
              <span class="slot-key">E</span>
            </button>
          </div>

          <div class="speed-cluster">
            <div class="speed-line">
              <span class="speed-num" id="hud-speed">0</span>
              <span class="speed-unit">KM/H</span>
            </div>
            <div class="drift-track">
              <div class="drift-fill" id="hud-drift-bar"></div>
            </div>
            <div class="drift-meta">
              <span id="hud-drift-status">DRIFT READY</span>
              <span id="hud-balance-sub">EMPTY SIDECAR</span>
            </div>
          </div>
        </div>
      </div>

      ${TouchController.template()}

      <!-- Screen 1: Landing Page -->
      <section class="overlay-screen" id="screen-landing">
        <div class="ticket-shell landing-shell">
          <div class="ticket-header">
            <img class="landing-crest" src="/assets/ui/crest.webp" alt="Sike-Kar Crest" />
            <div class="landing-title-block">
              <span class="ticket-kicker">THREE-WHEEL ARCADE PURSUIT</span>
              <h1 class="ticket-h1">SIKE-KAR DRIFT</h1>
            </div>
          </div>

          <div class="ticket-actions">
            <div class="landing-play-row">
              <button type="button" class="t-btn t-btn-primary t-btn-lg" id="btn-landing-play">PLAY</button>
              <button type="button" class="t-btn t-btn-jade t-btn-lg" id="btn-landing-mp">MULTIPLAYER</button>
            </div>
            <div class="ticket-sub-btns">
              <button type="button" class="t-btn" id="btn-landing-guide">GUIDE</button>
              <button type="button" class="t-btn" id="btn-landing-settings">SETTINGS</button>
            </div>
          </div>

          <div class="device-strip">
            <div class="seg-group">
              <span class="seg-label">DEVICE</span>
              <div class="seg-pills">
                <button type="button" class="seg-btn" data-platform="pc">PC</button>
                <button type="button" class="seg-btn" data-platform="mobile">MOBILE</button>
              </div>
            </div>
            <div class="seg-group hidden" id="landing-scheme-wrap">
              <span class="seg-label">TOUCH</span>
              <div class="seg-pills">
                <button type="button" class="seg-btn" data-scheme="joystick">JOYSTICK</button>
                <button type="button" class="seg-btn" data-scheme="buttons">BUTTONS</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Screen 2: Setup (Mode + Survival Duration + Skill) -->
      <section class="overlay-screen hidden" id="screen-setup">
        <div class="ticket-shell setup-shell">
          <div class="shell-topbar">
            <button type="button" class="t-btn t-btn-sm" id="btn-setup-back">BACK</button>
            <h2 class="shell-title">RACE TICKET</h2>
            <span class="shell-spacer"></span>
          </div>

          <div class="mode-row">
            <button type="button" class="mode-tile" id="mode-btn-infinite" data-mode="infinite">
              <img class="mode-tile-img" src="/assets/ui/mode-infinite.webp" alt="Infinite Mode" />
              <div class="mode-tile-text">
                <strong>INFINITE</strong>
                <span>Endless chase &amp; fares</span>
              </div>
            </button>
            <button type="button" class="mode-tile" id="mode-btn-survival" data-mode="survival">
              <img class="mode-tile-img" src="/assets/ui/mode-survival.webp" alt="Survival Mode" />
              <div class="mode-tile-text">
                <strong>SURVIVAL</strong>
                <span>Clock + Fares + Pagoda Exit</span>
              </div>
            </button>
          </div>

          <div class="duration-strip" id="setup-duration-row">
            <span class="strip-label">TIMER &amp; QUOTA</span>
            <div class="duration-pills">
              <button type="button" class="dur-btn" data-dur="60">1 MIN (1 FARE)</button>
              <button type="button" class="dur-btn" data-dur="180">3 MIN (3 FARES)</button>
              <button type="button" class="dur-btn" data-dur="300">5 MIN (5 FARES)</button>
            </div>
          </div>

          <div class="skill-picker-block">
            <span class="strip-label">SELECT SKILL</span>
            <div class="skill-pick-grid" id="setup-skill-grid">${skillButtonsHtml}</div>
            <div class="skill-caption-strip" id="setup-skill-caption"></div>
          </div>

          <button type="button" class="t-btn t-btn-primary t-btn-lg" id="btn-setup-start">START CHASE</button>
        </div>
      </section>

      <!-- Screen 2B: Multiplayer Host / Join Entry -->
      <section class="overlay-screen hidden" id="screen-mp-entry">
        <div class="ticket-shell mp-shell">
          <div class="shell-topbar">
            <button type="button" class="t-btn t-btn-sm" id="btn-mp-entry-back">BACK</button>
            <h2 class="shell-title">MULTIPLAYER ROOMS</h2>
            <span class="shell-spacer"></span>
          </div>

          <div class="mp-field-block">
            <label class="strip-label" for="mp-name-input">RIDER DISPLAY NAME (MAX 16)</label>
            <input class="mp-text-input" id="mp-name-input" type="text" maxlength="16" placeholder="Rider" autocomplete="nickname" />
          </div>

          <div class="mp-banner-status hidden" id="mp-entry-status">Connecting to room server...</div>
          <div class="mp-banner-error hidden" id="mp-entry-error" role="alert"></div>

          <div class="mp-entry-grid">
            <div class="mp-entry-card">
              <span class="strip-label">HOST PRIVATE ROOM</span>
              <p class="mp-card-copy">Creates a 4-letter code and shareable link for 2–4 riders.</p>
              <button type="button" class="t-btn t-btn-primary" id="btn-mp-host">HOST ROOM</button>
            </div>

            <div class="mp-entry-card">
              <label class="strip-label" for="mp-code-input">JOIN WITH 4-LETTER CODE</label>
              <input class="mp-code-input" id="mp-code-input" type="text" maxlength="4" placeholder="ABCD" autocomplete="off" spellcheck="false" />
              <button type="button" class="t-btn t-btn-jade" id="btn-mp-join">JOIN ROOM</button>
            </div>
          </div>
        </div>
      </section>

      <!-- Screen 2C: Multiplayer Room Lobby -->
      <section class="overlay-screen hidden" id="screen-mp-lobby">
        <div class="ticket-shell mp-lobby-shell">
          <div class="shell-topbar mp-lobby-topbar">
            <button type="button" class="t-btn t-btn-sm t-btn-danger" id="btn-mp-lobby-leave">LEAVE</button>
            <div class="mp-room-badge">
              <span class="strip-label">ROOM CODE</span>
              <strong id="mp-lobby-code">----</strong>
            </div>
            <button type="button" class="t-btn t-btn-sm" id="btn-mp-copy-link">COPY INVITE LINK</button>
          </div>

          <div class="mp-banner-error hidden" id="mp-lobby-notice" role="status"></div>

          <div class="mp-lobby-section">
            <div class="mp-section-head">
              <span class="strip-label">RIDERS</span>
              <span class="mp-count-pill" id="mp-lobby-count">1 / 4</span>
            </div>
            <div class="mp-roster-list" id="mp-lobby-roster"></div>
          </div>

          <div class="mp-lobby-section">
            <label class="strip-label" for="mp-lobby-name-input">YOUR NAME</label>
            <input class="mp-text-input mp-text-input-sm" id="mp-lobby-name-input" type="text" maxlength="16" placeholder="Rider" />
          </div>

          <div class="mp-lobby-section">
            <span class="strip-label">SIKE-KAR PAINT</span>
            <div class="mp-color-grid">${mpColorButtonsHtml}</div>
          </div>

          <div class="mp-lobby-section">
            <span class="strip-label">ACTIVE SKILL</span>
            <div class="mp-skill-grid">${mpSkillButtonsHtml}</div>
          </div>

          <div class="mp-lobby-section">
            <span class="strip-label">RACE TARGET (FIRST TO COMPLETE)</span>
            <div class="mp-fare-pills" id="mp-fare-host-wrap">${mpFareButtonsHtml}</div>
            <div class="mp-fare-readonly hidden" id="mp-fare-readonly">TARGET: 5 FARES (HOST SETS)</div>
          </div>

          <div class="mp-lobby-footer">
            <button type="button" class="t-btn t-btn-lg" id="btn-mp-ready">READY UP</button>
            <button type="button" class="t-btn t-btn-primary t-btn-lg hidden" id="btn-mp-start">START MATCH</button>
            <p class="mp-lobby-hint" id="mp-lobby-hint"></p>
          </div>
        </div>
      </section>

      <!-- Screen 3: Dedicated Guide Page -->
      <section class="overlay-screen hidden" id="screen-guide">
        <div class="ticket-shell guide-shell">
          <div class="shell-topbar">
            <button type="button" class="t-btn t-btn-sm" id="btn-guide-back">BACK</button>
            <h2 class="shell-title">STREET MANUAL</h2>
            <span class="shell-spacer"></span>
          </div>

          <div class="guide-tabs" id="guide-tabs">
            <button type="button" class="guide-tab active" data-tab="modes">MODES &amp; RULES</button>
            <button type="button" class="guide-tab" data-tab="skills">SKILLS</button>
            <button type="button" class="guide-tab" data-tab="items">ITEMS &amp; TOWN</button>
          </div>

          <div class="guide-body">
            <div class="guide-panel" data-panel="modes">
              <div class="guide-list">
                <div class="guide-row-item">
                  <img class="guide-thumb" src="/assets/ui/mode-survival.webp" alt="" />
                  <div class="guide-row-copy">
                    <div class="guide-row-head"><strong>SURVIVAL &amp; EXTRACTION</strong><span class="guide-tag">1M / 3M / 5M</span></div>
                    <p>Timer starts on your first input after a 10s Police Dispatch head start. Complete your fare quota (1 / 3 / 5 fares) and outlast the clock to unlock the Golden Pagoda route on radar.</p>
                  </div>
                </div>
                <div class="guide-row-item">
                  <img class="guide-thumb" src="/assets/ui/mode-infinite.webp" alt="" />
                  <div class="guide-row-copy">
                    <div class="guide-row-head"><strong>INFINITE MODE</strong><span class="guide-tag">HIGH SCORE</span></div>
                    <p>Escalating Heat 1–5 waves and endless passenger fares. Destroyed cruisers respawn from Police HQ.</p>
                  </div>
                </div>
                <div class="guide-row-item">
                  <img class="guide-thumb" src="/assets/ui/passenger.webp" alt="" />
                  <div class="guide-row-copy">
                    <div class="guide-row-head"><strong>PASSENGER FARES</strong><span class="guide-tag">PRESS F · +500</span></div>
                    <p>Enter a gold Pickup ring and press F (or tap PICK UP) to board instantly—adding real sidecar weight! Drive to the jade Dropoff beacon and press F for +500 score and -25% skill cooldown.</p>
                  </div>
                </div>
                <div class="guide-row-item">
                  <img class="guide-thumb" src="/assets/ui/drift.webp" alt="" />
                  <div class="guide-row-copy">
                    <div class="guide-row-head"><strong>DRIFT &amp; CURFEW</strong><span class="guide-tag">SPACE / TOUCH</span></div>
                    <p>Hold Drift while steering to charge Tier 1 (Gold) or Tier 2 (Crimson) turbo boosts. Do not hide along the outer perimeter fence—loitering 3s triggers a 5s curfew countdown.</p>
                  </div>
                </div>
              </div>
            </div>

            <div class="guide-panel hidden" data-panel="skills">
              <div class="guide-list">
                ${guideSkillsHtml}
                <div class="guide-row-item">
                  <img class="guide-thumb" src="/assets/ui/laphet-yay.webp" alt="Laphet Yay" />
                  <div class="guide-row-copy">
                    <div class="guide-row-head"><strong>LAPHET YAY CUP</strong><span class="guide-tag">+25 HP &amp; -40% CD</span></div>
                    <p>Tea cups restore +25 HP and shave 40% off your active skill cooldown. The Grand Tea Shop spawns a fresh cup every 8s—guarded by a dedicated cruiser.</p>
                  </div>
                </div>
              </div>
            </div>

            <div class="guide-panel hidden" data-panel="items">
              <div class="guide-list">
                ${guideItemsHtml}
                <div class="guide-row-item">
                  <img class="guide-thumb" src="/assets/ui/repair-wrench.webp" alt="Repair Garage" />
                  <div class="guide-row-copy">
                    <div class="guide-row-head"><strong>TOWN DISTRICTS</strong><span class="guide-tag">8 LANDMARKS</span></div>
                    <p>Park in the Southwest Repair Garage for 5s for a full 100 HP restore. Explore the 3D Flyover overpass, SE Open Drift Arena, Market Plaza, Heritage Monument, Banyan Park, Grand Tea Shop, and North Police HQ.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Screen 4: Settings -->
      <section class="overlay-screen hidden" id="screen-settings">
        <div class="ticket-shell settings-shell">
          <div class="shell-topbar">
            <button type="button" class="t-btn t-btn-sm" id="btn-settings-back">BACK</button>
            <h2 class="shell-title">SETTINGS</h2>
            <span class="shell-spacer"></span>
          </div>

          <div class="settings-rows">
            <div class="setting-line">
              <div>
                <strong>SOUND FX &amp; ENGINE</strong>
                <span>Street bell, drift screech, siren &amp; bursts</span>
              </div>
              <button type="button" class="t-btn t-btn-sm" id="btn-setting-mute">ON</button>
            </div>

            <div class="setting-line">
              <div>
                <strong>CAMERA SHAKE</strong>
                <span>Reduce high-impact camera jolt</span>
              </div>
              <button type="button" class="t-btn t-btn-sm" id="btn-setting-shake">FULL</button>
            </div>

            <div class="setting-line">
              <div>
                <strong>INPUT PLATFORM</strong>
                <span>Keyboard/Gamepad vs On-Screen Touch</span>
              </div>
              <div class="seg-pills">
                <button type="button" class="seg-btn" data-platform="pc">PC</button>
                <button type="button" class="seg-btn" data-platform="mobile">MOBILE</button>
              </div>
            </div>

            <div class="setting-line" id="settings-scheme-block">
              <div>
                <strong>MOBILE LAYOUT</strong>
                <span>Joystick (omni drive/steer) vs Classic 4-Steer</span>
              </div>
              <div class="seg-pills">
                <button type="button" class="seg-btn" data-scheme="joystick">JOYSTICK</button>
                <button type="button" class="seg-btn" data-scheme="buttons">BUTTONS</button>
              </div>
            </div>
          </div>

          <div class="controls-legend">
            <span><strong>PC</strong>: WASD/Arrows Drive · Space Drift · E Skill · Q Item · F Pickup/Drop · B Bell · C Rear</span>
            <span><strong>MOBILE</strong>: Joy (Omni-Stick + Drift/Skill/Item) · Buttons (Pedals + [↞ ◀ ▶ ↠])</span>
          </div>
        </div>
      </section>

      <!-- Screen 5: Pause -->
      <section class="overlay-screen hidden" id="screen-pause">
        <div class="ticket-shell compact-shell">
          <span class="ticket-kicker" id="pause-kicker">RUN PAUSED</span>
          <h2 class="shell-title" id="pause-title">PULL OVER</h2>
          <div class="ticket-actions">
            <button type="button" class="t-btn t-btn-primary" id="btn-pause-resume">RESUME</button>
            <button type="button" class="t-btn" id="btn-pause-restart">RESTART</button>
            <button type="button" class="t-btn hidden" id="btn-pause-settings">SETTINGS</button>
            <button type="button" class="t-btn" id="btn-pause-guide">GUIDE</button>
            <button type="button" class="t-btn t-btn-danger" id="btn-pause-home">BACK TO HOME</button>
          </div>
        </div>
      </section>

      <!-- Screen 6: Game Over -->
      <section class="overlay-screen hidden" id="screen-gameover">
        <div class="ticket-shell summary-shell">
          <span class="ticket-kicker" id="go-kicker">RUN OVER</span>
          <h2 class="go-headline" id="go-headline">BUSTED!</h2>
          <p class="go-sub" id="go-sub"></p>

          <div class="mp-standings hidden" id="go-mp-standings"></div>

          <div class="summary-grid" id="go-stats"></div>

          <div class="ticket-actions">
            <button type="button" class="t-btn t-btn-primary" id="btn-go-retry">PLAY AGAIN</button>
            <button type="button" class="t-btn" id="btn-go-home">BACK TO HOME</button>
          </div>
        </div>
      </section>

      <!-- Mobile Landscape Gate (Portrait blocker when platformMode === 'mobile') -->
      <section
        class="overlay-screen mobile-gate-overlay hidden"
        id="mobile-landscape-gate"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mlg-title"
      >
        <div class="ticket-shell compact-shell mobile-prompt-shell">
          <div class="mobile-rotate-graphic" aria-hidden="true">
            <svg viewBox="0 0 64 64" width="60" height="60">
              <rect class="rotate-phone-outline" x="18" y="8" width="28" height="48" rx="4" />
              <circle class="rotate-phone-dot" cx="32" cy="50" r="2.2" />
              <path
                class="rotate-arrow"
                d="M11 26c-3 6-2 14 4 19l-3 3 9 1-1-9-3 3c-4-3.5-5-9.5-2.5-14.5z"
              />
            </svg>
          </div>
          <span class="ticket-kicker">LANDSCAPE REQUIRED</span>
          <h2 class="shell-title" id="mlg-title">ROTATE TO LANDSCAPE</h2>
          <p class="mobile-prompt-copy" id="mlg-copy">
            Turn your phone sideways for full steering room, crisp radar view, and smooth drifting.
          </p>
          <button type="button" class="t-btn t-btn-primary" id="btn-mobile-gate-fs">
            ENTER FULLSCREEN &amp; ROTATE
          </button>
          <p class="mobile-gate-note hidden" id="mlg-fallback-note">
            Turn your phone sideways — if rotation does not switch automatically, unlock Portrait Orientation Lock in your device settings.
          </p>
        </div>
      </section>

      <!-- Mobile Fullscreen Prompt (Dismissible once per page load in landscape) -->
      <section
        class="overlay-screen mobile-fs-overlay hidden"
        id="mobile-fullscreen-prompt"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mfs-title"
      >
        <div class="ticket-shell compact-shell mobile-prompt-shell">
          <span class="ticket-kicker">BETTER IN FULLSCREEN</span>
          <h2 class="shell-title" id="mfs-title">PLAY FULLSCREEN</h2>
          <p class="mobile-prompt-copy">
            Hide browser bars for a wider street view and cleaner thumb controls while drifting.
          </p>
          <div class="ticket-actions">
            <button type="button" class="t-btn t-btn-primary" id="btn-mobile-fs-enter">
              PLAY IN FULLSCREEN
            </button>
            <button type="button" class="t-btn" id="btn-mobile-fs-dismiss">NOT NOW</button>
          </div>
        </div>
      </section>
    `;
  }

  private collectChoiceButtons(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-platform]').forEach((btn) => {
      const p = btn.dataset.platform as PlatformMode;
      const list = this.platformBtns.get(p) ?? [];
      list.push(btn);
      this.platformBtns.set(p, list);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-scheme]').forEach((btn) => {
      const s = btn.dataset.scheme as MobileControlScheme;
      const list = this.schemeBtns.get(s) ?? [];
      list.push(btn);
      this.schemeBtns.set(s, list);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((btn) => {
      this.modeBtns.set(btn.dataset.mode as GameMode, btn);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-dur]').forEach((btn) => {
      const sec = Number(btn.dataset.dur) as SurvivalDurationSec;
      this.durationBtns.set(sec, btn);
    });

    this.root.querySelectorAll<HTMLButtonElement>('.skill-pick-btn[data-skill]').forEach((btn) => {
      this.skillSelectBtns.set(btn.dataset.skill as SkillId, btn);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-mp-color]').forEach((btn) => {
      const id = btn.dataset.mpColor;
      if (id) this.mpColorBtns.set(id, btn);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-mp-skill]').forEach((btn) => {
      const id = btn.dataset.mpSkill as SkillId | undefined;
      if (id) this.mpSkillBtns.set(id, btn);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-mp-fare]').forEach((btn) => {
      const fare = Number(btn.dataset.mpFare) as FareTarget;
      this.mpFareBtns.set(fare, btn);
    });
  }

  private bindUIEvents(): void {
    this.q('#btn-landing-play').addEventListener('click', () => this.actions.onOpenSetup());
    this.q('#btn-landing-mp').addEventListener('click', () => this.actions.onOpenMultiplayer());
    this.q('#btn-landing-guide').addEventListener('click', () => this.actions.onOpenGuide());
    this.q('#btn-landing-settings').addEventListener('click', () => this.actions.onOpenSettings());

    this.q('#btn-setup-back').addEventListener('click', () => this.actions.onBackToLanding());
    this.q('#btn-setup-start').addEventListener('click', () => this.actions.onStartGame());

    this.q('#btn-mp-entry-back').addEventListener('click', () => this.actions.onBackToLanding());
    this.mpHostBtn.addEventListener('click', () => this.actions.onHostRoom(this.mpNameInput.value));
    this.mpJoinBtn.addEventListener('click', () =>
      this.actions.onJoinRoom(this.mpCodeInput.value, this.mpNameInput.value),
    );
    this.mpCodeInput.addEventListener('input', () => {
      this.mpCodeInput.value = this.mpCodeInput.value
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 4);
    });
    this.mpCodeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.actions.onJoinRoom(this.mpCodeInput.value, this.mpNameInput.value);
      }
    });

    this.q('#btn-mp-lobby-leave').addEventListener('click', () => this.actions.onLeaveMpRoom());
    this.mpCopyLinkBtn.addEventListener('click', () => {
      const code = this.mpLobbyCodeEl.textContent?.trim() ?? '';
      if (!code || code === '----') return;
      const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(code)}`;
      navigator.clipboard?.writeText(inviteUrl).catch(() => {
        // Clipboard permission unavailable in non-HTTPS contexts; show URL in hint fallback
        this.mpLobbyHintEl.textContent = `Invite link: ${inviteUrl}`;
      });
      this.mpCopyLinkBtn.textContent = 'COPIED!';
      window.clearTimeout(this.copyResetTimer);
      this.copyResetTimer = window.setTimeout(() => {
        this.mpCopyLinkBtn.textContent = 'COPY INVITE LINK';
      }, 1500);
    });

    this.mpLobbyNameInput.addEventListener('change', () => {
      this.actions.onUpdateMpName(this.mpLobbyNameInput.value);
    });
    this.mpLobbyNameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.mpLobbyNameInput.blur();
      }
    });

    for (const [colorId, btn] of this.mpColorBtns) {
      btn.addEventListener('click', () => this.actions.onSelectMpColor(colorId));
    }
    for (const [skillId, btn] of this.mpSkillBtns) {
      btn.addEventListener('click', () => this.actions.onSelectMpSkill(skillId));
    }
    for (const [fare, btn] of this.mpFareBtns) {
      btn.addEventListener('click', () => this.actions.onSetFareTarget(fare));
    }
    this.mpReadyBtn.addEventListener('click', () => this.actions.onToggleMpReady());
    this.mpStartBtn.addEventListener('click', () => this.actions.onStartMpMatch());

    this.q('#btn-guide-back').addEventListener('click', () => this.actions.onCloseGuide());
    this.q('#btn-settings-back').addEventListener('click', () => this.actions.onCloseSettings());

    this.q('#btn-pause-resume').addEventListener('click', () => this.actions.onResumeGame());
    this.pauseRestartBtn.addEventListener('click', () => this.actions.onRestartGame());
    this.pauseSettingsBtn.addEventListener('click', () => this.actions.onOpenPauseSettings());
    this.pauseGuideBtn.addEventListener('click', () => this.actions.onOpenGuide());
    this.pauseHomeBtn.addEventListener('click', () => {
      if (this.sessionMode === 'multiplayer') {
        this.actions.onLeaveMpRoom();
      } else {
        this.actions.onBackToLanding();
      }
    });

    this.goRetryBtn.addEventListener('click', () => {
      if (this.sessionMode === 'multiplayer') {
        this.actions.onBackToMpLobby();
      } else {
        this.actions.onRestartGame();
      }
    });
    this.goHomeBtn.addEventListener('click', () => {
      if (this.sessionMode === 'multiplayer') {
        this.actions.onLeaveMpRoom();
      } else {
        this.actions.onBackToLanding();
      }
    });

    // Guide tabs
    this.root.querySelectorAll<HTMLButtonElement>('.guide-tab').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const target = tabBtn.dataset.tab as 'modes' | 'skills' | 'items';
        this.activeGuideTab = target;
        this.root.querySelectorAll<HTMLButtonElement>('.guide-tab').forEach((t) => {
          t.classList.toggle('active', t.dataset.tab === this.activeGuideTab);
        });
        this.root.querySelectorAll<HTMLElement>('.guide-panel').forEach((panel) => {
          panel.classList.toggle('hidden', panel.dataset.panel !== this.activeGuideTab);
        });
      });
    });

    // Platform & scheme buttons
    for (const [mode, btns] of this.platformBtns) {
      btns.forEach((b) => b.addEventListener('click', () => this.actions.onSetPlatformMode(mode)));
    }
    for (const [scheme, btns] of this.schemeBtns) {
      btns.forEach((b) =>
        b.addEventListener('click', () => this.actions.onSetMobileControlScheme(scheme)),
      );
    }

    // Mode / duration / skill setup
    for (const [mode, btn] of this.modeBtns) {
      btn.addEventListener('click', () => this.actions.onSetGameMode(mode));
    }
    for (const [sec, btn] of this.durationBtns) {
      btn.addEventListener('click', () => this.actions.onSetSurvivalDuration(sec));
    }
    for (const [skillId, btn] of this.skillSelectBtns) {
      btn.addEventListener('click', () => this.actions.onSetSkill(skillId));
      btn.addEventListener('mouseenter', () => this.renderSkillCaption(skillId));
    }

    this.muteToggleBtn.addEventListener('click', () => this.actions.onToggleMute());
    this.shakeToggleBtn.addEventListener('click', () => this.actions.onToggleReduceShake());

    // HUD buttons
    this.bellBtn.addEventListener('click', () => this.actions.onRingBell());
    this.hudMuteBtn.addEventListener('click', () => this.actions.onToggleMute());
    this.hudPauseBtn.addEventListener('click', () => this.actions.onPauseGame());
    this.hudSkillSlot.addEventListener('click', () => this.actions.onActivateSkill());
    this.hudItemSlot.addEventListener('click', () => this.actions.onUseItem());
    this.hudInteractBtn.addEventListener('click', () => this.actions.onInteract());

    this.hudFullscreenBtn.addEventListener('click', () => {
      if (!this.isFullscreenActive()) {
        void this.enterFullscreenAndLandscape();
      } else {
        const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> | void };
        if (typeof document.exitFullscreen === 'function') {
          document.exitFullscreen().catch(() => {
            // Ignore
          });
        } else if (typeof doc.webkitExitFullscreen === 'function') {
          Promise.resolve(doc.webkitExitFullscreen()).catch(() => {
            // Ignore
          });
        }
      }
    });

    this.mobileGateFsBtn.addEventListener('click', () => {
      window.clearTimeout(this.mobileGateFallbackTimer);
      void this.enterFullscreenAndLandscape().then(() => {
        if (!this.mobileGateOpen) return;
        this.mobileGateFallbackTimer = window.setTimeout(() => {
          if (this.mobileGateOpen) {
            this.mobileGateFallbackNoteEl.classList.remove('hidden');
          }
        }, 120);
      });
    });

    this.mobileFsEnterBtn.addEventListener('click', () => {
      this.fullscreenPromptDismissed = true;
      void this.enterFullscreenAndLandscape();
    });

    this.mobileFsDismissBtn.addEventListener('click', () => {
      this.fullscreenPromptDismissed = true;
      this.evaluateMobilePrompts();
    });

    const onFullscreenChanged = () => {
      this.syncFullscreenButton();
      this.evaluateMobilePrompts();
    };
    document.addEventListener('fullscreenchange', onFullscreenChanged);
    document.addEventListener('webkitfullscreenchange', onFullscreenChanged);

    const onViewportChanged = () => this.evaluateMobilePrompts();
    window.addEventListener('resize', onViewportChanged);
    window.addEventListener('orientationchange', () => {
      onViewportChanged();
      window.clearTimeout(this.orientationPromptTimer);
      this.orientationPromptTimer = window.setTimeout(onViewportChanged, 120);
    });

    // Rearview hold
    const setRear = (active: boolean) => {
      this.touchController.setLookBack(active);
      this.rearViewBtn.classList.toggle('active', active);
    };
    this.rearViewBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      setRear(true);
    });
    const clearRear = () => setRear(false);
    this.rearViewBtn.addEventListener('pointerup', clearRear);
    this.rearViewBtn.addEventListener('pointercancel', clearRear);
    this.rearViewBtn.addEventListener('pointerleave', clearRear);
  }

  private renderSkillCaption(skillId: SkillId): void {
    const s = SKILLS_CATALOG[skillId];
    this.setupSkillCaptionEl.innerHTML = `
      <div class="setup-hero-medallion" data-skill="${s.id}">
        <img src="${s.icon}" alt="${s.name}" />
      </div>
      <div class="setup-hero-copy">
        <div class="setup-hero-head">
          <strong>${s.name}</strong>
          <span class="caption-cd">${s.cooldownLabel}</span>
        </div>
        <span class="caption-desc">${s.detailDesc}</span>
      </div>
    `;
  }

  private syncFullscreenButton(): void {
    const isFs = this.isFullscreenActive();
    this.hudFullscreenBtn.innerHTML = isFs ? SVG_EXIT_FULLSCREEN : SVG_FULLSCREEN;
  }

  private supportsFullscreen(): boolean {
    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    return (
      typeof docEl.requestFullscreen === 'function' ||
      typeof docEl.webkitRequestFullscreen === 'function'
    );
  }

  private supportsOrientationLock(): boolean {
    const orient = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    return typeof orient?.lock === 'function';
  }

  private isFullscreenActive(): boolean {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    return Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
  }

  private syncTouchVisibility(): void {
    const isMobile = this.currentSettings?.platformMode === 'mobile';
    this.touchController.setVisible(
      this.currentState === 'playing' && isMobile && !this.mobileGateOpen,
    );
  }

  /** Attempt browser fullscreen followed by landscape orientation lock inside a user gesture. */
  private async enterFullscreenAndLandscape(): Promise<boolean> {
    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    try {
      if (!this.isFullscreenActive()) {
        if (typeof docEl.requestFullscreen === 'function') {
          await docEl.requestFullscreen();
        } else if (typeof docEl.webkitRequestFullscreen === 'function') {
          await Promise.resolve(docEl.webkitRequestFullscreen());
        }
      }
    } catch {
      // Ignore fullscreen rejection if blocked by platform/browser policy
    }

    try {
      const orient = screen.orientation as ScreenOrientation & {
        lock?: (orientation: string) => Promise<void>;
      };
      if (typeof orient?.lock === 'function') {
        await orient.lock('landscape');
      }
    } catch {
      // Ignore orientation lock failures on unsupported/locked devices
    }

    this.syncFullscreenButton();
    this.evaluateMobilePrompts();
    return this.isFullscreenActive() && window.innerWidth >= window.innerHeight;
  }

  /** Re-evaluate portrait landscape gate and opening fullscreen prompt for mobile mode. */
  evaluateMobilePrompts(): void {
    const isMobile = this.currentSettings?.platformMode === 'mobile';
    const isPortrait = window.innerHeight > window.innerWidth;
    const nextGateOpen = isMobile && isPortrait;
    const wasGateOpen = this.mobileGateOpen;
    const wasFsPromptOpen = !this.mobileFullscreenPromptEl.classList.contains('hidden');
    this.mobileGateOpen = nextGateOpen;

    this.mobileLandscapeGateEl.classList.toggle('hidden', !nextGateOpen);

    if (nextGateOpen) {
      const canAttemptAuto = this.supportsFullscreen() || this.supportsOrientationLock();
      this.mobileGateFsBtn.classList.toggle('hidden', !canAttemptAuto);
      if (!canAttemptAuto) {
        this.mobileGateFallbackNoteEl.classList.remove('hidden');
      } else if (!wasGateOpen) {
        this.mobileGateFallbackNoteEl.classList.add('hidden');
      }
    } else {
      window.clearTimeout(this.mobileGateFallbackTimer);
      this.mobileGateFallbackNoteEl.classList.add('hidden');
    }

    if (this.isFullscreenActive()) {
      this.fullscreenPromptDismissed = true;
    }

    const canShowOpeningPrompt =
      this.currentState !== 'playing' &&
      this.currentState !== 'paused' &&
      this.currentState !== 'gameover';
    const showFullscreenPrompt =
      isMobile &&
      !nextGateOpen &&
      canShowOpeningPrompt &&
      !this.isFullscreenActive() &&
      !this.fullscreenPromptDismissed &&
      this.supportsFullscreen();
    this.mobileFullscreenPromptEl.classList.toggle('hidden', !showFullscreenPrompt);

    if ((nextGateOpen && !wasGateOpen) || (showFullscreenPrompt && !wasFsPromptOpen)) {
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        !active.closest('#mobile-landscape-gate, #mobile-fullscreen-prompt')
      ) {
        active.blur();
      }
    }

    this.syncTouchVisibility();

    // Auto-pause Solo runs when rotating back to portrait; keep MP world live underneath
    if (
      nextGateOpen &&
      !wasGateOpen &&
      this.currentState === 'playing' &&
      this.sessionMode === 'solo'
    ) {
      this.actions.onPauseGame();
    }
  }

  isMobileGateOpen(): boolean {
    return this.mobileGateOpen;
  }

  private subscribeBus(): void {
    this.bus.on('scoreChanged', ({ score, delta }) => {
      this.targetScore = score;
      if (delta > 0) {
        this.scoreDeltaEl.textContent = `+${delta}`;
        this.scoreDeltaEl.classList.add('show');
        window.clearTimeout(this.scoreDeltaTimeout);
        this.scoreDeltaTimeout = window.setTimeout(() => {
          this.scoreDeltaEl.classList.remove('show');
        }, 900);
      }
    });

    this.bus.on('heatChanged', ({ heat }) => {
      const pips = this.heatStarsEl.querySelectorAll<HTMLElement>('.heat-pip');
      pips.forEach((pip, idx) => pip.classList.toggle('active', idx < heat));
    });

    this.bus.on('healthChanged', ({ health, maxHealth }) => {
      const pct = Math.max(0, Math.min(100, (health / maxHealth) * 100));
      const rounded = `${Math.ceil(health)}`;
      const fillState = pct <= 25 ? 'critical' : pct <= 55 ? 'warn' : 'ok';

      for (const bar of [this.healthBarEl, this.mobileHealthBarEl]) {
        bar.style.width = `${pct.toFixed(1)}%`;
        bar.dataset.state = fillState;
      }
      this.healthPctEl.textContent = rounded;
      this.mobileHealthPctEl.textContent = rounded;
    });

    this.bus.on('bustedChanged', ({ progress }) => {
      const active = progress > 1;
      this.bustedBannerEl.classList.toggle('hidden', !active);
      this.bustedBarEl.style.width = `${Math.min(100, progress).toFixed(1)}%`;
    });

    this.bus.on('graceChanged', ({ waitingForInput, graceSeconds }) => {
      if (waitingForInput) {
        this.graceBannerEl.textContent =
          this.currentSettings?.platformMode === 'mobile'
            ? 'DRIVE TO START'
            : 'PRESS ANY DRIVE KEY TO START';
        this.graceBannerEl.classList.remove('hidden');
        this.graceBannerEl.classList.add('waiting');
      } else if (graceSeconds > 0.05) {
        this.graceBannerEl.textContent = `POLICE DISPATCH IN ${Math.ceil(graceSeconds)}s`;
        this.graceBannerEl.classList.remove('hidden', 'waiting');
      } else {
        this.graceBannerEl.classList.add('hidden');
      }
    });

    this.bus.on('extractionChanged', ({ active, distMeters, quotaMet, faresLeft }) => {
      if (active) {
        this.extractionBannerEl.textContent = `EXTRACT AT PAGODA — ${Math.round(distMeters)}m`;
        this.extractionBannerEl.classList.remove('hidden', 'locked');
      } else if (!quotaMet && faresLeft > 0) {
        this.extractionBannerEl.textContent = `FINISH ${faresLeft} FARE${faresLeft > 1 ? 'S' : ''} TO OPEN PAGODA`;
        this.extractionBannerEl.classList.remove('hidden');
        this.extractionBannerEl.classList.add('locked');
      } else {
        this.extractionBannerEl.classList.add('hidden');
      }
    });

    this.bus.on('perimeterWarning', ({ active, secondsLeft }) => {
      this.perimeterBannerEl.classList.toggle('hidden', !active);
      if (active) {
        this.perimeterBannerEl.textContent = `RETURN TO TOWN! ${secondsLeft.toFixed(1)}s`;
      }
    });

    this.bus.on('repairProgress', ({ active, progress }) => {
      this.repairBannerEl.classList.toggle('hidden', !active);
      if (active) {
        this.repairBarEl.style.width = `${Math.min(100, progress * 100).toFixed(1)}%`;
      }
    });

    this.bus.on('fareChanged', (fare: FareHudState) => {
      this.farePillEl.classList.toggle('has-passenger', fare.hasPassenger);
      const quotaPrefix =
        fare.faresRequired > 0 ? `[${fare.faresDone}/${fare.faresRequired}] ` : `[${fare.faresDone}] `;

      this.hudInteractBtn.classList.toggle('can-interact', fare.canInteract);
      this.hudInteractBtn.classList.toggle('mode-pickup', fare.interactAction === 'pickup');
      this.hudInteractBtn.classList.toggle('mode-dropoff', fare.interactAction === 'dropoff');

      if (fare.canInteract && fare.interactAction === 'pickup') {
        this.hudInteractLabel.textContent = 'PICK UP';
        this.fareTextEl.textContent = `${quotaPrefix}PRESS F TO PICK UP`;
        this.fareDwellEl.style.width = '100%';
      } else if (fare.canInteract && fare.interactAction === 'dropoff') {
        this.hudInteractLabel.textContent = 'DROP OFF';
        this.fareTextEl.textContent = `${quotaPrefix}PRESS F TO DROP OFF`;
        this.fareDwellEl.style.width = '100%';
      } else if (fare.hasPassenger) {
        this.hudInteractLabel.textContent = 'INTERACT';
        this.fareTextEl.textContent = `${quotaPrefix}DROP: ${fare.destinationName.toUpperCase()}`;
        this.fareDwellEl.style.width = '100%';
      } else {
        this.hudInteractLabel.textContent = 'INTERACT';
        this.fareTextEl.textContent =
          this.sessionMode === 'multiplayer'
            ? `${quotaPrefix}${fare.destinationName.toUpperCase()}`
            : `${quotaPrefix}PICKUP PASSENGER`;
        this.fareDwellEl.style.width = '0%';
      }
    });

    this.bus.on('driftChanged', ({ isDrifting, charge, tier, boostActive }) => {
      const pct = Math.min(100, charge);
      this.driftBarEl.style.width = `${pct.toFixed(1)}%`;
      this.driftBarEl.dataset.tier = boostActive ? 'boost' : String(tier);
      if (boostActive) {
        this.driftStatusEl.textContent = 'TURBO BOOST!';
      } else if (isDrifting) {
        this.driftStatusEl.textContent = tier === 2 ? 'SUPER CHARGE!' : tier === 1 ? 'BOOST READY' : 'DRIFTING...';
      } else {
        this.driftStatusEl.textContent = 'DRIFT READY';
      }
    });

    this.bus.on('driftCallout', ({ phase, points, combo, rankLabel, tier }) => {
      if (phase === 'clear') {
        if (performance.now() < this.driftCashLockUntil) return;
        this.driftCalloutEl.classList.add('hidden');
        this.driftCalloutEl.classList.remove('pop-rank', 'is-cashin');
        return;
      }

      window.clearTimeout(this.driftCashTimeout);
      if (phase !== 'cash_in') {
        this.driftCashLockUntil = 0;
        this.driftCalloutEl.classList.remove('is-cashin');
      }

      this.driftCalloutEl.classList.remove('hidden');
      this.driftCalloutEl.dataset.tier = String(tier);

      if (combo >= 2) {
        this.dcComboEl.textContent = `${combo}× COMBO`;
        this.dcComboEl.classList.remove('hidden');
      } else {
        this.dcComboEl.classList.add('hidden');
      }

      if (rankLabel) {
        this.dcRankEl.textContent = rankLabel;
        this.dcRankEl.classList.remove('hidden');
      } else {
        this.dcRankEl.classList.add('hidden');
      }

      this.dcPtsEl.textContent = `+${points.toLocaleString()}`;

      if (phase === 'rank_up') {
        this.driftCalloutEl.classList.remove('pop-rank');
        void this.driftCalloutEl.offsetWidth;
        this.driftCalloutEl.classList.add('pop-rank');
      } else if (phase === 'cash_in') {
        this.driftCalloutEl.classList.remove('pop-rank', 'is-cashin');
        void this.driftCalloutEl.offsetWidth;
        this.driftCalloutEl.classList.add('is-cashin');
        this.driftCashLockUntil = performance.now() + 1120;
        this.driftCashTimeout = window.setTimeout(() => {
          this.driftCalloutEl.classList.add('hidden');
          this.driftCalloutEl.classList.remove('is-cashin');
        }, 1150);
      }
    });

    this.bus.on('skillChanged', (skill: SkillHudState) => {
      const isLive = skill.activeRemaining > 0 || skill.highlight === 'active_toggle';
      const isCooldown = skill.cooldownRemaining > 0 && skill.activeRemaining <= 0;

      this.hudSkillSlot.dataset.skill = skill.skillId;
      if (this.hudSkillImg.getAttribute('src') !== skill.icon) {
        this.hudSkillImg.src = skill.icon;
      }

      if (isLive) {
        this.hudSkillBadge.textContent =
          skill.skillId === 'tar' ? 'STOP' : `${skill.activeRemaining.toFixed(1)}s`;
        this.hudSkillBadge.classList.remove('hidden');
        this.hudSkillBadge.classList.add('is-live');
      } else if (isCooldown) {
        this.hudSkillBadge.textContent = `${Math.ceil(skill.cooldownRemaining)}s`;
        this.hudSkillBadge.classList.remove('hidden', 'is-live');
      } else {
        this.hudSkillBadge.textContent = '';
        this.hudSkillBadge.classList.add('hidden');
        this.hudSkillBadge.classList.remove('is-live');
      }

      const cdPct =
        isCooldown && skill.maxCooldown > 0
          ? Math.min(1, skill.cooldownRemaining / skill.maxCooldown) * 100
          : 0;
      this.hudSkillCdFill.style.height = `${cdPct.toFixed(1)}%`;

      this.hudSkillSlot.classList.toggle('on-cooldown', isCooldown);
      this.hudSkillSlot.classList.toggle('is-active', isLive);
      this.hudSkillSlot.classList.toggle('hl-rammed-boost', skill.highlight === 'rammed_boost');
      this.hudSkillSlot.classList.toggle('hl-rammed-penalty', skill.highlight === 'rammed_penalty');

      this.touchController.updateSkillState(skill);
    });

    this.bus.on('itemChanged', (item: ItemHudState) => {
      const hasItem = Boolean(item.itemId && item.ammo > 0);
      this.hudItemSlot.dataset.item = hasItem && item.itemId ? item.itemId : '';
      this.hudItemSlot.classList.toggle('disabled', !hasItem);
      this.hudItemSlot.classList.toggle('has-item', hasItem);

      if (hasItem && item.itemId) {
        if (this.hudItemImg.getAttribute('src') !== item.icon) {
          this.hudItemImg.src = item.icon;
        }
        this.hudItemImg.classList.remove('hidden');
        this.hudItemEmpty.classList.add('hidden');
        this.hudItemCount.textContent = `×${item.ammo}`;
        this.hudItemCount.classList.remove('hidden');
      } else {
        this.hudItemImg.classList.add('hidden');
        this.hudItemEmpty.classList.remove('hidden');
        this.hudItemCount.classList.add('hidden');
      }

      this.touchController.updateItemState(item);
    });

    this.bus.on('popup', ({ text, tone }) => {
      const el = document.createElement('div');
      el.className = `popup-msg ${tone}`;
      el.textContent = text;
      this.popupStackEl.appendChild(el);
      if (this.popupStackEl.children.length > 3) {
        this.popupStackEl.firstElementChild?.remove();
      }
      window.setTimeout(() => el.remove(), 1750);
    });

    this.bus.on('settingsChanged', (s) => this.applySettings(s));
  }

  private applySettings(s: GameSettings): void {
    this.currentSettings = s;
    const isMobile = s.platformMode === 'mobile';
    document.body.classList.toggle('platform-mobile', isMobile);
    document.body.classList.toggle('platform-pc', !isMobile);

    this.hudMuteBtn.innerHTML = s.muted ? SVG_VOLUME_OFF : SVG_VOLUME_ON;
    this.muteToggleBtn.textContent = s.muted ? 'MUTED' : 'ON';
    this.shakeToggleBtn.textContent = s.reduceShake ? 'REDUCED' : 'FULL';

    this.landingSchemeWrap.classList.toggle('hidden', !isMobile);
    this.settingsSchemeBlock.classList.toggle('hidden', !isMobile);
    this.durationRowEl.classList.toggle('hidden', s.selectedMode !== 'survival');

    for (const [mode, btns] of this.platformBtns) {
      btns.forEach((b) => b.classList.toggle('active', mode === s.platformMode));
    }
    for (const [scheme, btns] of this.schemeBtns) {
      btns.forEach((b) => b.classList.toggle('active', scheme === s.mobileControlScheme));
    }
    for (const [mode, btn] of this.modeBtns) {
      btn.classList.toggle('active', mode === s.selectedMode);
    }
    for (const [sec, btn] of this.durationBtns) {
      btn.classList.toggle('active', sec === s.survivalDuration);
    }
    for (const [skillId, btn] of this.skillSelectBtns) {
      btn.classList.toggle('active', skillId === s.selectedSkill);
    }

    this.renderSkillCaption(s.selectedSkill);
    if (this.sessionMode === 'solo') {
      this.modeBadgeEl.textContent =
        s.selectedMode === 'survival'
          ? `SURVIVAL ${s.survivalDuration / 60}M`
          : 'INFINITE';
    } else {
      this.modeBadgeEl.textContent = `MP · TARGET ${this.mpFareTarget} FARES`;
    }

    this.touchController.setScheme(s.mobileControlScheme);
    this.evaluateMobilePrompts();
  }

  setSessionMode(mode: SessionMode, fareTarget?: FareTarget): void {
    this.sessionMode = mode;
    if (fareTarget) {
      this.mpFareTarget = fareTarget;
    }
    const isMp = mode === 'multiplayer';
    document.body.classList.toggle('mp-session', isMp);

    if (isMp) {
      this.modeBadgeEl.textContent = `MP · TARGET ${this.mpFareTarget} FARES`;
      this.pauseKickerEl.textContent = 'MULTIPLAYER ROOM';
      this.pauseTitleEl.textContent = 'MENU (LIVE WORLD)';
      this.pauseRestartBtn.classList.add('hidden');
      this.pauseGuideBtn.classList.add('hidden');
      this.pauseSettingsBtn.classList.remove('hidden');
      this.pauseHomeBtn.textContent = 'LEAVE ROOM';
      this.heatStarsEl.classList.remove('hidden');
      this.farePillEl.classList.remove('hidden');
      this.hudItemSlot.classList.remove('hidden');
      this.hudInteractBtn.classList.remove('hidden');
      this.mpScoreboardEl.classList.remove('hidden');
      this.mpRespawnBannerEl.classList.add('hidden');
      this.graceBannerEl.classList.add('hidden');
      this.extractionBannerEl.classList.add('hidden');
      this.perimeterBannerEl.classList.add('hidden');
      this.repairBannerEl.classList.add('hidden');
      this.bustedBannerEl.classList.add('hidden');
    } else {
      const s = this.currentSettings;
      this.modeBadgeEl.textContent =
        s?.selectedMode === 'survival'
          ? `SURVIVAL ${s.survivalDuration / 60}M`
          : 'INFINITE';
      this.pauseKickerEl.textContent = 'RUN PAUSED';
      this.pauseTitleEl.textContent = 'PULL OVER';
      this.pauseRestartBtn.classList.remove('hidden');
      this.pauseGuideBtn.classList.remove('hidden');
      this.pauseSettingsBtn.classList.add('hidden');
      this.pauseHomeBtn.textContent = 'BACK TO HOME';
      this.heatStarsEl.classList.remove('hidden');
      this.farePillEl.classList.remove('hidden');
      this.hudItemSlot.classList.remove('hidden');
      this.hudInteractBtn.classList.remove('hidden');
      this.mpScoreboardEl.classList.add('hidden');
      this.mpScoreboardEl.innerHTML = '';
      this.mpRespawnBannerEl.classList.add('hidden');
    }
  }

  renderMpScoreboard(
    players: PlayerRaceState[],
    localPlayerId: string | null,
    fareTarget: number,
  ): void {
    this.mpScoreboardEl.innerHTML = '';
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const color = getColorOption(p.colorId);
      const row = document.createElement('div');
      row.className = 'mp-sb-row';
      if (p.id === localPlayerId) row.classList.add('is-you');
      if (i === 0 && p.faresDone > 0) row.classList.add('is-leader');
      if (p.respawning) row.classList.add('is-down');

      const dot = document.createElement('span');
      dot.className = 'mp-sb-dot';
      dot.style.backgroundColor = color.cssHex;

      const nameEl = document.createElement('span');
      nameEl.className = 'mp-sb-name';
      nameEl.textContent = p.id === localPlayerId ? `${p.name} (YOU)` : p.name;

      const badge = document.createElement('span');
      badge.className = 'mp-sb-carry';
      if (p.respawning) {
        badge.textContent = '✕';
        badge.classList.add('down');
      } else if (p.hasPassenger) {
        badge.textContent = '●';
        badge.classList.add('busy');
      }

      const countEl = document.createElement('strong');
      countEl.className = 'mp-sb-fares';
      countEl.textContent = `${p.faresDone}/${fareTarget}`;

      row.append(dot, nameEl, badge, countEl);
      this.mpScoreboardEl.appendChild(row);
    }
  }

  setMpRespawnBanner(active: boolean, reasonLabel = 'WRECKED', secondsLeft = 0): void {
    this.mpRespawnBannerEl.classList.toggle('hidden', !active);
    if (active) {
      this.mpRespawnBannerEl.textContent = `${reasonLabel} — RESPAWNING IN ${secondsLeft.toFixed(1)}s`;
    }
  }

  setMpEntryState(opts: {
    defaultName?: string;
    prefillCode?: string;
    connecting?: boolean;
    error?: string | null;
  }): void {
    if (opts.defaultName !== undefined && this.mpNameInput.value.trim() === '') {
      this.mpNameInput.value = opts.defaultName;
    }
    if (opts.prefillCode !== undefined) {
      this.mpCodeInput.value = opts.prefillCode.toUpperCase().slice(0, 4);
    }
    const busy = Boolean(opts.connecting);
    this.mpHostBtn.disabled = busy;
    this.mpJoinBtn.disabled = busy;
    this.mpEntryStatusEl.classList.toggle('hidden', !busy);

    const err = opts.error?.trim() ?? '';
    this.mpEntryErrorEl.textContent = err;
    this.mpEntryErrorEl.classList.toggle('hidden', err.length === 0);
  }

  renderMpLobby(
    room: RoomSnapshot,
    localPlayerId: string | null,
    notice?: string | null,
  ): void {
    this.mpLobbyCodeEl.textContent = room.code;
    this.mpLobbyCountEl.textContent = `${room.players.length} / 4`;

    const isHost = localPlayerId !== null && room.hostId === localPlayerId;
    const localMember = room.players.find((p) => p.id === localPlayerId) ?? null;

    if (localMember && document.activeElement !== this.mpLobbyNameInput) {
      this.mpLobbyNameInput.value = localMember.name;
    }

    this.mpLobbyRosterEl.innerHTML = '';
    for (const player of room.players) {
      const color = getColorOption(player.colorId);
      const row = document.createElement('div');
      row.className = 'mp-roster-row';
      if (player.id === localPlayerId) row.classList.add('is-you');

      const left = document.createElement('div');
      left.className = 'mp-roster-left';

      const chip = document.createElement('span');
      chip.className = 'mp-roster-color';
      chip.style.backgroundColor = color.cssHex;

      const nameEl = document.createElement('strong');
      nameEl.className = 'mp-roster-name';
      nameEl.textContent = player.name;

      left.append(chip, nameEl);

      if (player.id === localPlayerId) {
        const youBadge = document.createElement('span');
        youBadge.className = 'mp-tag mp-tag-you';
        youBadge.textContent = 'YOU';
        left.appendChild(youBadge);
      }
      if (player.id === room.hostId) {
        const hostBadge = document.createElement('span');
        hostBadge.className = 'mp-tag mp-tag-host';
        hostBadge.textContent = 'HOST';
        left.appendChild(hostBadge);
      }

      const right = document.createElement('div');
      right.className = 'mp-roster-right';

      const skillBadge = document.createElement('span');
      skillBadge.className = 'mp-tag mp-tag-skill';
      skillBadge.textContent = SKILLS_CATALOG[player.skillId]?.name ?? player.skillId;

      const statusBadge = document.createElement('span');
      if (player.id === room.hostId) {
        statusBadge.className = 'mp-tag mp-tag-ready';
        statusBadge.textContent = 'HOST READY';
      } else {
        statusBadge.className = player.ready ? 'mp-tag mp-tag-ready' : 'mp-tag mp-tag-wait';
        statusBadge.textContent = player.ready ? 'READY' : 'WAITING';
      }

      right.append(skillBadge, statusBadge);
      row.append(left, right);
      this.mpLobbyRosterEl.appendChild(row);
    }

    for (const [colorId, btn] of this.mpColorBtns) {
      btn.classList.toggle('active', localMember?.colorId === colorId);
    }
    for (const [skillId, btn] of this.mpSkillBtns) {
      btn.classList.toggle('active', localMember?.skillId === skillId);
    }
    for (const [fare, btn] of this.mpFareBtns) {
      btn.classList.toggle('active', room.fareTarget === fare);
    }

    this.mpFareHostWrapEl.classList.toggle('hidden', !isHost);
    this.mpFareReadonlyEl.classList.toggle('hidden', isHost);
    this.mpFareReadonlyEl.textContent = `TARGET: ${room.fareTarget} FARES (HOST SETS)`;

    this.mpReadyBtn.classList.toggle('hidden', isHost);
    this.mpStartBtn.classList.toggle('hidden', !isHost);

    if (isHost) {
      const hasEnoughPlayers = room.players.length >= 2;
      const allGuestsReady = room.players.every((p) => p.id === room.hostId || p.ready);
      const canStart = hasEnoughPlayers && allGuestsReady;
      this.mpStartBtn.disabled = !canStart;
      if (!hasEnoughPlayers) {
        this.mpLobbyHintEl.textContent = 'Share the room code or invite link — need at least 2 riders to start.';
      } else if (!allGuestsReady) {
        this.mpLobbyHintEl.textContent = 'Waiting for all guests to click READY UP.';
      } else {
        this.mpLobbyHintEl.textContent = `All ${room.players.length} riders ready! Click START MATCH to drop in.`;
      }
    } else {
      const ready = Boolean(localMember?.ready);
      this.mpReadyBtn.textContent = ready ? 'CANCEL READY' : 'READY UP';
      this.mpReadyBtn.classList.toggle('t-btn-jade', !ready);
      this.mpLobbyHintEl.textContent = ready
        ? 'You are ready! Waiting for the host to launch.'
        : 'Pick your paint & skill, then press READY UP.';
    }

    const note = notice?.trim() ?? '';
    this.mpLobbyNoticeEl.textContent = note;
    this.mpLobbyNoticeEl.classList.toggle('hidden', note.length === 0);
  }

  syncRemoteNameplates(plates: RemoteNameplateData[]): void {
    const activeIds = new Set<string>();
    for (const plate of plates) {
      activeIds.add(plate.id);
      let el = this.nameplatePool.get(plate.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'mp-nameplate';
        const dot = document.createElement('span');
        dot.className = 'mp-np-dot';
        const text = document.createElement('span');
        text.className = 'mp-np-name';
        el.append(dot, text);
        this.mpNameplateLayerEl.appendChild(el);
        this.nameplatePool.set(plate.id, el);
      }

      const dot = el.firstElementChild as HTMLElement;
      const nameEl = el.lastElementChild as HTMLElement;
      dot.style.backgroundColor = plate.colorCss;
      if (nameEl.textContent !== plate.name) {
        nameEl.textContent = plate.name;
      }
      el.style.transform = `translate3d(${Math.round(plate.x)}px, ${Math.round(plate.y)}px, 0) translate(-50%, -100%)`;
      el.style.opacity = plate.distance > 110 ? '0.68' : '1';
    }

    for (const [id, el] of this.nameplatePool) {
      if (!activeIds.has(id)) {
        el.remove();
        this.nameplatePool.delete(id);
      }
    }
  }

  getTouchInput(): TouchInputSnapshot {
    if (this.mobileGateOpen) {
      return { throttle: 0, brake: 0, steer: 0, drift: false, lookBack: false };
    }
    return this.touchController.sample();
  }

  resetScoreDisplay(): void {
    this.displayedScore = 0;
    this.targetScore = 0;
    this.scoreValEl.textContent = '0';
  }

  setGameState(state: GameState, stats?: GameSummaryStats): void {
    this.currentState = state;
    this.landingEl.classList.toggle('hidden', state !== 'landing');
    this.setupEl.classList.toggle('hidden', state !== 'setup');
    this.mpEntryEl.classList.toggle('hidden', state !== 'mp_entry');
    this.mpLobbyEl.classList.toggle('hidden', state !== 'mp_lobby');
    this.guideEl.classList.toggle('hidden', state !== 'guide');
    this.settingsEl.classList.toggle('hidden', state !== 'settings');
    this.pauseEl.classList.toggle('hidden', state !== 'paused');
    this.gameOverEl.classList.toggle('hidden', state !== 'gameover');

    const inRun = state === 'playing' || state === 'paused';
    this.hudEl.classList.toggle('hidden', !inRun);
    this.copHpLayerEl.classList.toggle('hidden', state !== 'playing');
    this.mpNameplateLayerEl.classList.toggle('hidden', !inRun || this.sessionMode !== 'multiplayer');
    this.floatingLayerEl.classList.toggle('hidden', !inRun);

    this.evaluateMobilePrompts();

    if (state !== 'playing') {
      this.rearViewBtn.classList.remove('active');
      window.clearTimeout(this.driftCashTimeout);
      this.driftCashLockUntil = 0;
      this.driftCalloutEl.classList.add('hidden');
      this.driftCalloutEl.classList.remove('pop-rank', 'is-cashin');
    }

    if (this.sessionMode !== 'multiplayer' || !inRun) {
      this.syncRemoteNameplates([]);
    }

    if (state === 'gameover' && stats) {
      this.renderGameOver(stats);
    }
  }

  spawnFloatingNumber(
    screenX: number,
    screenY: number,
    text: string,
    kind: 'damage' | 'heal' | 'hit_cop' | 'score',
  ): void {
    const el = document.createElement('div');
    el.className = `floating-num fn-${kind}`;
    el.textContent = text;
    el.style.left = `${Math.round(screenX)}px`;
    el.style.top = `${Math.round(screenY)}px`;
    this.floatingLayerEl.appendChild(el);
    window.setTimeout(() => el.remove(), 880);
  }

  syncCopHealthBars(bars: CopHpBarData[]): void {
    const activeIds = new Set<number>();
    for (const b of bars) {
      activeIds.add(b.id);
      let el = this.copBarPool.get(b.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'cop-hp-bar';
        el.innerHTML = '<div class="cop-hp-fill"></div>';
        this.copHpLayerEl.appendChild(el);
        this.copBarPool.set(b.id, el);
      }
      el.style.transform = `translate3d(${Math.round(b.x)}px, ${Math.round(b.y)}px, 0)`;
      el.classList.toggle('stunned', b.stunned);
      const fill = el.firstElementChild as HTMLElement;
      fill.style.width = `${Math.max(0, Math.min(100, b.pct * 100)).toFixed(0)}%`;
    }

    for (const [id, el] of this.copBarPool) {
      if (!activeIds.has(id)) {
        el.remove();
        this.copBarPool.delete(id);
      }
    }
  }

  private renderGameOver(stats: GameSummaryStats): void {
    const kicker = this.q('#go-kicker');
    const headline = this.q('#go-headline');
    const sub = this.q('#go-sub');
    const grid = this.q('#go-stats');

    const mm = String(Math.floor(stats.survivalTime / 60)).padStart(2, '0');
    const ss = String(Math.floor(stats.survivalTime % 60)).padStart(2, '0');

    if (stats.isMultiplayer && stats.mpStandings) {
      const targetFares = stats.mpTargetFares ?? this.mpFareTarget;
      const isWinner =
        Boolean(stats.mpLocalPlayerId) && stats.mpWinnerId === stats.mpLocalPlayerId;
      const winner = stats.mpStandings.find((s) => s.id === stats.mpWinnerId);
      const winnerName = winner?.name ?? 'RIDER';

      kicker.textContent =
        stats.mpReason === 'opponents_left'
          ? `FORFEIT WIN · TARGET ${targetFares} FARES`
          : `RACE COMPLETE · TARGET ${targetFares} FARES`;
      headline.textContent = isWinner ? 'YOU WIN!' : `${winnerName.toUpperCase()} WINS!`;
      headline.className = isWinner ? 'go-headline win' : 'go-headline lose';
      sub.textContent =
        stats.mpReason === 'opponents_left'
          ? 'All rivals disconnected or left the room.'
          : `${winnerName} hit ${targetFares} completed fares first.`;

      this.goMpStandingsEl.innerHTML = '';
      this.goMpStandingsEl.classList.remove('hidden');
      for (const s of stats.mpStandings) {
        const color = getColorOption(s.colorId);
        const row = document.createElement('div');
        row.className = 'mp-standing-row';
        if (s.id === stats.mpLocalPlayerId) row.classList.add('is-you');
        if (s.id === stats.mpWinnerId) row.classList.add('is-winner');

        const rank = document.createElement('span');
        rank.className = 'mp-st-rank';
        rank.textContent = `#${s.rank}`;

        const chip = document.createElement('span');
        chip.className = 'mp-roster-color';
        chip.style.backgroundColor = color.cssHex;

        const name = document.createElement('strong');
        name.className = 'mp-st-name';
        name.textContent = s.name;

        row.append(rank, chip, name);

        if (s.id === stats.mpLocalPlayerId) {
          const youTag = document.createElement('span');
          youTag.className = 'mp-tag mp-tag-you';
          youTag.textContent = 'YOU';
          row.appendChild(youTag);
        }
        if (!s.connected) {
          const dcTag = document.createElement('span');
          dcTag.className = 'mp-tag';
          dcTag.textContent = 'LEFT';
          row.appendChild(dcTag);
        }

        const fares = document.createElement('span');
        fares.className = 'mp-st-fares';
        fares.textContent = `${s.faresDone}/${targetFares} FARES`;

        const pts = document.createElement('strong');
        pts.className = 'mp-st-score';
        pts.textContent = `${Math.floor(s.score).toLocaleString()} PTS`;

        row.append(fares, pts);
        this.goMpStandingsEl.appendChild(row);
      }

      grid.innerHTML = `
        <div class="stat-cell"><span>YOUR SCORE</span><strong>${Math.floor(stats.score).toLocaleString()}</strong></div>
        <div class="stat-cell"><span>MATCH TIME</span><strong>${mm}:${ss}</strong></div>
        <div class="stat-cell"><span>YOUR FARES</span><strong>${stats.faresDone}/${targetFares}</strong></div>
        <div class="stat-cell"><span>BEST DRIFT</span><strong>+${Math.floor(stats.bestDrift)}</strong></div>
      `;

      this.goRetryBtn.textContent = 'BACK TO LOBBY';
      this.goHomeBtn.textContent = 'LEAVE ROOM';
      return;
    }

    this.goMpStandingsEl.innerHTML = '';
    this.goMpStandingsEl.classList.add('hidden');
    this.goRetryBtn.textContent = 'PLAY AGAIN';
    this.goHomeBtn.textContent = 'BACK TO HOME';

    if (stats.reason === 'survived') {
      kicker.textContent = 'EXTRACTION COMPLETE';
      headline.textContent = 'SURVIVED!';
      headline.className = 'go-headline win';
      sub.textContent = 'You met your fare quota and reached the Golden Pagoda.';
    } else if (stats.reason === 'quota_missed') {
      kicker.textContent = 'QUOTA SHORTFALL';
      headline.textContent = 'TIME UP!';
      headline.className = 'go-headline lose';
      sub.textContent = 'You missed the Survival fare quota before the clock expired.';
    } else if (stats.reason === 'out_of_bounds') {
      kicker.textContent = 'CURFEW BREACH';
      headline.textContent = 'PERIMETER BUSTED!';
      headline.className = 'go-headline lose';
      sub.textContent = 'Patrol units sealed off the outer perimeter fence.';
    } else if (stats.reason === 'wrecked') {
      kicker.textContent = 'TOTALED FRAME';
      headline.textContent = 'WRECKED!';
      headline.className = 'go-headline lose';
      sub.textContent = 'Visit the SW Repair Garage or collect Laphet Yay cups to mend HP.';
    } else {
      kicker.textContent = 'PURSUIT ENDED';
      headline.textContent = 'BUSTED!';
      headline.className = 'go-headline lose';
      sub.textContent = 'Surrounded! Use Drift Boosts, Skills, or Road Items to break free.';
    }

    const fareVal =
      stats.faresRequired > 0
        ? `${stats.faresDone}/${stats.faresRequired}`
        : `${stats.faresDone}`;

    grid.innerHTML = `
      <div class="stat-cell"><span>FINAL SCORE</span><strong>${Math.floor(stats.score).toLocaleString()}</strong></div>
      <div class="stat-cell"><span>RUN TIME</span><strong>${mm}:${ss}</strong></div>
      <div class="stat-cell"><span>FARES</span><strong>${fareVal}</strong></div>
      <div class="stat-cell"><span>BEST DRIFT</span><strong>+${Math.floor(stats.bestDrift)}</strong></div>
      <div class="stat-cell"><span>COPS WRECKED / JUKED</span><strong>${stats.copsJuked}</strong></div>
      <div class="stat-cell"><span>PEAK HEAT</span><strong>LVL ${stats.peakHeat}</strong></div>
    `;
  }

  updateLiveWidgets(
    speedMs: number,
    clockSeconds: number,
    rollAngle: number,
    playerX: number,
    playerZ: number,
    playerYaw: number,
    hasPassenger: boolean,
    world: TownWorld,
    cops: PoliceUnit[],
    activeObjective: RadarObjectiveMarker | RadarObjectiveMarker[] | null,
    rivals: RivalRadarMarker[] = [],
    totalRiders?: number,
  ): void {
    this.displayedScore += (this.targetScore - this.displayedScore) * 0.22;
    this.scoreValEl.textContent = Math.round(this.displayedScore).toLocaleString();

    const m = Math.floor(Math.max(0, clockSeconds) / 60);
    const s = Math.floor(Math.max(0, clockSeconds) % 60);
    this.timeValEl.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    this.timeValEl.classList.toggle(
      'urgent',
      this.sessionMode === 'solo' &&
        this.currentSettings?.selectedMode === 'survival' &&
        clockSeconds <= 15 &&
        clockSeconds > 0,
    );

    const kmh = Math.round(Math.abs(speedMs) * 3.6);
    this.speedNumEl.textContent = String(kmh);

    const leanDeg = Math.round((rollAngle * 180) / Math.PI);
    const riderCount = totalRiders ?? rivals.length + 1;
    this.balanceSubEl.textContent = hasPassenger
      ? `PASSENGER ON BOARD (${leanDeg >= 0 ? '+' : ''}${leanDeg}°)`
      : this.sessionMode === 'multiplayer'
        ? `FIRST TO ${this.mpFareTarget} FARES (${riderCount} ${riderCount === 1 ? 'RIDER' : 'RIDERS'})`
        : 'EMPTY SIDECAR';

    const objectiveList = Array.isArray(activeObjective)
      ? activeObjective
      : activeObjective
        ? [activeObjective]
        : [];
    this.drawCenteredRadar(playerX, playerZ, playerYaw, world, cops, objectiveList, rivals);
  }

  private drawCenteredRadar(
    playerX: number,
    playerZ: number,
    playerYaw: number,
    world: TownWorld,
    cops: PoliceUnit[],
    activeObjectives: RadarObjectiveMarker[],
    rivals: RivalRadarMarker[],
  ): void {
    const ctx = this.minimapCtx;
    const size = this.minimapCanvas.width;
    const half = size * 0.5;
    const radius = half - 4;
    const radarRange = 135;
    const scale = radius / radarRange;

    const cos = Math.cos(playerYaw);
    const sin = Math.sin(playerYaw);
    const toRadar = (wx: number, wz: number): [number, number] => {
      const dx = wx - playerX;
      const dz = wz - playerZ;
      const rx = dx * cos - dz * sin;
      const rz = dx * sin + dz * cos;
      return [half + rx * scale, half + rz * scale];
    };

    const drawBadgeCircle = (
      x: number,
      y: number,
      bg: string,
      border: string,
      label: string,
      textColor: string,
      r = 7.2,
    ): void => {
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = textColor;
      ctx.font = `900 ${r >= 7 ? 9 : 8}px "Trebuchet MS", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x, y + 0.6);
    };

    const drawPersonPin = (x: number, y: number, r = 8): void => {
      ctx.fillStyle = '#e5a93b';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#090706';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Person head + shoulders silhouette
      ctx.fillStyle = '#090706';
      ctx.beginPath();
      ctx.arc(x, y - 2.3, 2.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y + 4.4, 3.6, Math.PI, 0);
      ctx.fill();
    };

    const drawFlagPin = (x: number, y: number, r = 8): void => {
      ctx.fillStyle = '#2a9d6f';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f3e9d2';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Flag pole + pennant
      ctx.strokeStyle = '#090706';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x - 2.2, y + 4);
      ctx.lineTo(x - 2.2, y - 4);
      ctx.stroke();
      ctx.fillStyle = '#f3e9d2';
      ctx.beginPath();
      ctx.moveTo(x - 1.8, y - 4);
      ctx.lineTo(x + 4.0, y - 1.5);
      ctx.lineTo(x - 1.8, y + 1.0);
      ctx.closePath();
      ctx.fill();
    };

    ctx.clearRect(0, 0, size, size);

    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, radius, 0, Math.PI * 2);
    ctx.clip();

    // Base tarmac fill
    ctx.fillStyle = '#161310';
    ctx.fillRect(0, 0, size, size);

    // 1. Road grid rotated relative to player heading
    ctx.strokeStyle = '#332c25';
    ctx.lineWidth = Math.max(2.5, 11 * scale);
    for (const c of AVENUE_COORDS) {
      const [ax1, ay1] = toRadar(c, -WORLD_HALF_SIZE);
      const [ax2, ay2] = toRadar(c, WORLD_HALF_SIZE);
      ctx.beginPath();
      ctx.moveTo(ax1, ay1);
      ctx.lineTo(ax2, ay2);
      ctx.stroke();

      const [bx1, by1] = toRadar(-WORLD_HALF_SIZE, c);
      const [bx2, by2] = toRadar(WORLD_HALF_SIZE, c);
      ctx.beginPath();
      ctx.moveTo(bx1, by1);
      ctx.lineTo(bx2, by2);
      ctx.stroke();
    }

    // 2. Elevated 3D Flyover ribbon at x = -48, z in [-44, 44]
    const [fx1, fy1] = toRadar(-48, -44);
    const [fx2, fy2] = toRadar(-48, 44);
    ctx.strokeStyle = '#6c7a89';
    ctx.lineWidth = Math.max(3, 9 * scale);
    ctx.beginPath();
    ctx.moveTo(fx1, fy1);
    ctx.lineTo(fx2, fy2);
    ctx.stroke();

    // 3. Town perimeter ring
    ctx.strokeStyle = '#c8372d';
    ctx.lineWidth = 1.5;
    const [p1x, p1y] = toRadar(-WORLD_HALF_SIZE, -WORLD_HALF_SIZE);
    const [p2x, p2y] = toRadar(WORLD_HALF_SIZE, -WORLD_HALF_SIZE);
    const [p3x, p3y] = toRadar(WORLD_HALF_SIZE, WORLD_HALF_SIZE);
    const [p4x, p4y] = toRadar(-WORLD_HALF_SIZE, WORLD_HALF_SIZE);
    ctx.beginPath();
    ctx.moveTo(p1x, p1y);
    ctx.lineTo(p2x, p2y);
    ctx.lineTo(p3x, p3y);
    ctx.lineTo(p4x, p4y);
    ctx.closePath();
    ctx.stroke();

    // 4. Special Town Landmarks (intuitive circular letter badges)
    for (const lm of world.landmarks) {
      const [lx, ly] = toRadar(lm.x, lm.z);
      if (Math.hypot(lx - half, ly - half) > radius + 14) continue;

      switch (lm.kind) {
        case 'police_station':
          drawBadgeCircle(lx, ly, '#2563eb', '#f3e9d2', 'P', '#ffffff');
          break;
        case 'tea_shop':
          drawBadgeCircle(lx, ly, '#16a34a', '#f3e9d2', 'T', '#ffffff');
          break;
        case 'repair_shop':
          drawBadgeCircle(lx, ly, '#0d9488', '#f3e9d2', 'R', '#ffffff');
          break;
        case 'drift_field':
          ctx.strokeStyle = '#e5a93b';
          ctx.lineWidth = 1.4;
          ctx.strokeRect(lx - 11, ly - 11, 22, 22);
          drawBadgeCircle(lx, ly, '#d97706', '#090706', 'D', '#090706', 6.4);
          break;
        case 'pagoda':
          drawBadgeCircle(lx, ly, '#e5a93b', '#090706', '★', '#090706', 8.2);
          break;
        case 'supermarket':
          drawBadgeCircle(lx, ly, '#ea580c', '#f3e9d2', 'M', '#ffffff', 6.4);
          break;
        case 'monument':
          drawBadgeCircle(lx, ly, '#7c3aed', '#f3e9d2', 'H', '#ffffff', 6.4);
          break;
        case 'park':
          drawBadgeCircle(lx, ly, '#15803d', '#f3e9d2', 'K', '#ffffff', 6.4);
          break;
      }
    }

    // 5. Survival Golden Pagoda BFS Route Polyline when Extraction is open
    if (world.isExtractionActive()) {
      const route = world.getRoadPathPoints(
        playerX,
        playerZ,
        world.extractionPos.x,
        world.extractionPos.z,
      );
      if (route.length >= 2) {
        ctx.strokeStyle = '#2a9d6f';
        ctx.lineWidth = 3;
        ctx.beginPath();
        const [rx0, ry0] = toRadar(route[0].x, route[0].z);
        ctx.moveTo(rx0, ry0);
        for (let i = 1; i < route.length; i++) {
          const [rxi, ryi] = toRadar(route[i].x, route[i].z);
          ctx.lineTo(rxi, ryi);
        }
        ctx.stroke();
      }

      const [ex, ey] = toRadar(world.extractionPos.x, world.extractionPos.z);
      ctx.strokeStyle = '#e5a93b';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(ex, ey, 11, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 6. Active Pickups (Person icon) / Dropoff (Flag icon) inside radar
    for (const obj of activeObjectives) {
      const [ox, oy] = toRadar(obj.x, obj.z);
      if (Math.hypot(ox - half, oy - half) <= radius - 4) {
        if (obj.isDropoff) {
          drawFlagPin(ox, oy, 8);
        } else {
          drawPersonPin(ox, oy, 8);
        }
      }
    }

    // 7. Police Cruisers (chasing = bright red + white rim, patrolling = slate, stunned = cyan)
    for (const cop of cops) {
      if (cop.destroyed) continue;
      const [cx, cy] = toRadar(cop.pos.x, cop.pos.z);
      if (cop.stunTimer > 0) {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(cx, cy, 3.1, 0, Math.PI * 2);
        ctx.fill();
      } else if (cop.isChasing) {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(cx, cy, 3.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else {
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.arc(cx, cy, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 8. Remote Multiplayer Rivals inside radar
    for (const rival of rivals) {
      const [rx, ry] = toRadar(rival.x, rival.z);
      if (Math.hypot(rx - half, ry - half) > radius - 3) continue;
      ctx.save();
      ctx.translate(rx, ry);
      ctx.rotate(playerYaw - rival.yaw);
      ctx.fillStyle = rival.colorCss;
      ctx.strokeStyle = '#090706';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(4.4, 4.5);
      ctx.lineTo(0, 2);
      ctx.lineTo(-4.4, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();

    // Rim indicators for off-radar rivals
    for (const rival of rivals) {
      const [rx, ry] = toRadar(rival.x, rival.z);
      const dx = rx - half;
      const dy = ry - half;
      if (Math.hypot(dx, dy) > radius - 3) {
        const ang = Math.atan2(dy, dx);
        const mx = half + Math.cos(ang) * (radius - 3);
        const my = half + Math.sin(ang) * (radius - 3);
        ctx.save();
        ctx.fillStyle = rival.colorCss;
        ctx.strokeStyle = '#090706';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(mx, my, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Rim directional markers for off-radar objectives / extraction
    for (const obj of activeObjectives) {
      const [ox, oy] = toRadar(obj.x, obj.z);
      const dx = ox - half;
      const dy = oy - half;
      if (Math.hypot(dx, dy) > radius - 4) {
        const ang = Math.atan2(dy, dx);
        const mx = half + Math.cos(ang) * (radius - 3);
        const my = half + Math.sin(ang) * (radius - 3);
        if (obj.isDropoff) {
          drawFlagPin(mx, my, 6.2);
        } else {
          drawPersonPin(mx, my, 6.2);
        }
      }
    }

    if (world.isExtractionActive()) {
      const [ex, ey] = toRadar(world.extractionPos.x, world.extractionPos.z);
      const dx = ex - half;
      const dy = ey - half;
      if (Math.hypot(dx, dy) > radius - 4) {
        const ang = Math.atan2(dy, dx);
        const mx = half + Math.cos(ang) * (radius - 3);
        const my = half + Math.sin(ang) * (radius - 3);
        drawBadgeCircle(mx, my, '#e5a93b', '#090706', '★', '#090706', 6.5);
      }
    }

    // Crisp outer lacquer bezel
    ctx.strokeStyle = '#e5a93b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(half, half, radius, 0, Math.PI * 2);
    ctx.stroke();

    // Rotating North ("N") indicator on rim
    const nx = half + Math.sin(playerYaw) * (radius - 9);
    const ny = half - Math.cos(playerYaw) * (radius - 9);
    drawBadgeCircle(nx, ny, '#090706', '#e5a93b', 'N', '#e5a93b', 6.2);

    // Player Sike-Kar fixed dead-center pointing UP
    ctx.fillStyle = '#f3e9d2';
    ctx.beginPath();
    ctx.moveTo(half, half - 6);
    ctx.lineTo(half + 4.4, half + 4.5);
    ctx.lineTo(half, half + 2);
    ctx.lineTo(half - 4.4, half + 4.5);
    ctx.closePath();
    ctx.fill();
  }
}
