import * as THREE from 'three';
import './style.css';
import {
  EventBus,
  FareHudState,
  GameMode,
  GameOverReason,
  GameSettings,
  GameState,
  InputState,
  ItemHudState,
  MobileControlScheme,
  PlatformMode,
  SKILLS_CATALOG,
  SessionMode,
  SkillId,
  SoloDifficulty,
  SurvivalDurationSec,
  WORLD_HALF_SIZE,
  isMpOnlySkill,
  livesForSoloDifficulty,
  requiredFaresForDuration,
} from './types';
import { SoundEngine } from './audio/SoundEngine';
import { SikeKarMesh } from './entities/SikeKarMesh';
import { RemotePlayerManager } from './entities/RemotePlayerManager';
import { TownWorld } from './world/TownWorld';
import { SikeKarController } from './physics/SikeKarController';
import { EffectsManager } from './fx/EffectsManager';
import { ChaseCamera } from './camera/ChaseCamera';
import { PoliceManager } from './entities/PoliceManager';
import { SkillManager } from './skills/SkillManager';
import { ObjectiveManager } from './gameplay/ObjectiveManager';
import { ItemManager } from './gameplay/ItemManager';
import { MultiplayerClient } from './net/MultiplayerClient';
import { PingMonitor } from './net/PingMonitor';
import {
  MP_DRIFT_SCORE_REPORT_MAX,
  MP_RESPAWN_COOLDOWN_MS,
  MP_RESPAWN_POINTS,
  POSE_BROADCAST_INTERVAL_MS,
  PoliceUnitSnapshot,
  RaceStateSnapshot,
  RespawnPoint,
  RoomSnapshot,
  SIKE_KAR_COLORS,
  SpawnPoint,
  WreckReason,
  getColorOption,
  normalizeRoomCode,
  sanitizeDisplayName,
} from './shared/protocol';
import { CopHpBarData, UIManager } from './ui/UIManager';

const SETTINGS_STORAGE_KEY = 'sike_kar_settings_v3';
const MP_NAME_STORAGE_KEY = 'sike_kar_mp_name';
const TUTORIAL_SEEN_STORAGE_KEY = 'sike_kar_tutorial_seen_v1';

function hasSeenTutorial(): boolean {
  try {
    return window.localStorage.getItem(TUTORIAL_SEEN_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function markTutorialSeen(): void {
  try {
    window.localStorage.setItem(TUTORIAL_SEEN_STORAGE_KEY, '1');
  } catch {
    // Ignore storage errors
  }
}

function loadSavedMpName(): string {
  try {
    return sanitizeDisplayName(window.localStorage.getItem(MP_NAME_STORAGE_KEY));
  } catch {
    return 'Rider';
  }
}

function saveMpName(name: string): string {
  const clean = sanitizeDisplayName(name);
  try {
    window.localStorage.setItem(MP_NAME_STORAGE_KEY, clean);
  } catch {
    // Ignore storage errors
  }
  return clean;
}

function detectDefaultPlatform(): PlatformMode {
  if (window.matchMedia?.('(pointer: coarse)').matches) return 'mobile';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) return 'mobile';
  if ((navigator.maxTouchPoints ?? 0) > 0 && Math.min(window.innerWidth, window.innerHeight) <= 900) {
    return 'mobile';
  }
  return 'pc';
}

function loadSavedSettings(): GameSettings {
  const defaults: GameSettings = {
    muted: false,
    reduceShake: false,
    showFps: false,
    platformMode: detectDefaultPlatform(),
    mobileControlScheme: 'joystick',
    selectedMode: 'survival',
    survivalDuration: 60,
    soloDifficulty: 'normal',
    selectedSkill: 'boom',
  };
  try {
    const v3Raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    const raw =
      v3Raw ??
      window.localStorage.getItem('sike_kar_settings_v2') ??
      window.localStorage.getItem('sike_kar_settings_v1');
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    const validSkill = parsed.selectedSkill && parsed.selectedSkill in SKILLS_CATALOG;
    const validDur =
      v3Raw !== null &&
      (parsed.survivalDuration === 60 ||
        parsed.survivalDuration === 180 ||
        parsed.survivalDuration === 300);
    return {
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : defaults.muted,
      reduceShake: typeof parsed.reduceShake === 'boolean' ? parsed.reduceShake : defaults.reduceShake,
      showFps: typeof parsed.showFps === 'boolean' ? parsed.showFps : defaults.showFps,
      platformMode:
        parsed.platformMode === 'pc' || parsed.platformMode === 'mobile'
          ? parsed.platformMode
          : defaults.platformMode,
      mobileControlScheme:
        parsed.mobileControlScheme === 'joystick' || parsed.mobileControlScheme === 'buttons'
          ? parsed.mobileControlScheme
          : defaults.mobileControlScheme,
      selectedMode:
        v3Raw !== null &&
        (parsed.selectedMode === 'infinite' || parsed.selectedMode === 'survival')
          ? parsed.selectedMode
          : defaults.selectedMode,
      survivalDuration: validDur ? parsed.survivalDuration! : defaults.survivalDuration,
      soloDifficulty:
        parsed.soloDifficulty === 'easy' ||
        parsed.soloDifficulty === 'normal' ||
        parsed.soloDifficulty === 'hard'
          ? parsed.soloDifficulty
          : defaults.soloDifficulty,
      selectedSkill: validSkill ? parsed.selectedSkill! : defaults.selectedSkill,
    };
  } catch {
    return defaults;
  }
}

declare global {
  interface Window {
    __SIKE_KAR_DEBUG__?: () => Record<string, unknown>;
  }
}

class SikeKarGame {
  private readonly bus = new EventBus();
  private readonly sound = new SoundEngine();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly chaseCam: ChaseCamera;
  private readonly world: TownWorld;
  private readonly sikeKarMesh: SikeKarMesh;
  private readonly player: SikeKarController;
  private readonly fx: EffectsManager;
  private readonly police: PoliceManager;
  private readonly skills: SkillManager;
  private readonly objectives: ObjectiveManager;
  private readonly items: ItemManager;
  private readonly remotePlayers = new RemotePlayerManager();
  private readonly mp = new MultiplayerClient();
  private readonly pingMonitor = new PingMonitor();
  private readonly ui: UIManager;

  private state: GameState = 'landing';
  private sessionMode: SessionMode = 'solo';
  private tutorialPausedSolo = false;
  private guideReturnState: 'landing' | 'paused' = 'landing';
  private settingsReturnState: 'landing' | 'paused' = 'landing';
  private settings: GameSettings = loadSavedSettings();
  private mpName = loadSavedMpName();
  private mpColorId = SIKE_KAR_COLORS[0].id;
  private bellSeq = 0;
  private lastPoseSentMs = 0;
  private mpRespawning = false;
  private mpRespawnSecLeft = 0;
  private mpRespawnReasonLabel = 'WRECKED';
  private mpSpawnProtectUntilMs = 0;
  private mpCopsSnapshot: PoliceUnitSnapshot[] = [];
  private mpHeatLevel = 1;
  private mpDispatchMsLeft = 15000;
  private mpBustedProgress = 0;
  private mpPendingScoreDelta = 0;
  private lastScoreReportSentMs = 0;
  private readonly prevRoleModelWanted = new Map<string, boolean>();

  private score = 0;
  private survivalTime = 0;
  private survivalScoreAccum = 0;
  private peakHeat = 1;
  private nearestActiveCopDist = Infinity;
  private waitingForInput = true;
  private graceTimer = 10;
  private dispatchAnnounced = false;
  private extractionAnnounced = false;
  private soloLivesLeft = 2;
  private soloRespawning = false;
  private soloRespawnSecLeft = 0;
  private soloRespawnReasonLabel = 'WRECKED';

  private latestItemHud: ItemHudState = { itemId: null, icon: '', name: 'Empty', ammo: 0, maxAmmo: 0 };
  private latestFareHud: FareHudState = {
    hasPassenger: false,
    pickupProgress: 0,
    destinationName: '',
    faresDone: 0,
    faresRequired: 0,
    canInteract: false,
    interactAction: 'none',
  };

  private readonly keys = new Set<string>();
  private rightMouseDrift = false;
  private bellQueued = false;
  private skillQueued = false;
  private itemQueued = false;
  private interactQueued = false;
  private prevGamepadPause = false;
  private prevGamepadBell = false;
  private prevGamepadSkill = false;
  private prevGamepadItem = false;
  private prevGamepadInteract = false;

  private readonly projVec = new THREE.Vector3();
  private lastTimestamp = performance.now();
  private elapsedTime = 0;
  private fps = 60;
  private fpsUiAccum = 0;

  constructor() {
    const appEl = document.getElementById('app')!;
    const uiRootEl = document.getElementById('ui-root')!;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    const maxDpr = this.settings.platformMode === 'mobile' ? 1.75 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxDpr));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    appEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf4b678);
    this.scene.fog = new THREE.FogExp2(0xebb076, 0.0044);

    this.setupLighting();

    this.chaseCam = new ChaseCamera(window.innerWidth / window.innerHeight);
    this.world = new TownWorld(this.scene);

    this.sikeKarMesh = new SikeKarMesh();
    this.scene.add(this.sikeKarMesh.root);
    this.scene.add(this.remotePlayers.group);

    this.fx = new EffectsManager(this.scene);
    this.player = new SikeKarController(this.sikeKarMesh, this.bus, this.sound);
    this.police = new PoliceManager(this.scene, this.world, this.bus, this.fx, this.sound);
    this.skills = new SkillManager(this.scene, this.bus, this.sound, this.fx);
    this.skills.setRoadBlockerHooks({
      onOpenTarget: () => this.ui.openFullMapForRoadBlocker(),
      onCloseTarget: () => {
        if (this.ui.isRoadBlockerTargetMode()) {
          this.ui.closeFullMap();
        }
      },
    });
    this.objectives = new ObjectiveManager(this.scene, this.bus, this.sound);
    this.items = new ItemManager(this.scene, this.bus, this.fx, this.sound);

    this.bindMultiplayerHandlers();

    this.ui = new UIManager(uiRootEl, this.bus, {
      onOpenSetup: () => this.openScreen('setup'),
      onOpenMultiplayer: () => this.openMultiplayerEntry(),
      onOpenTutorial: () => this.openTutorial(),
      onCloseTutorial: () => this.closeTutorial(),
      onOpenGuide: () => {
        this.guideReturnState = this.state === 'paused' ? 'paused' : 'landing';
        this.openScreen('guide');
      },
      onCloseGuide: () => {
        if (this.guideReturnState === 'paused') {
          this.state = 'paused';
          this.ui.setGameState('paused');
        } else {
          this.state = 'landing';
          this.ui.setGameState('landing');
        }
      },
      onOpenSettings: () => {
        this.settingsReturnState = 'landing';
        this.openScreen('settings');
      },
      onOpenPauseSettings: () => {
        this.settingsReturnState = 'paused';
        this.openScreen('settings');
      },
      onCloseSettings: () => {
        if (this.settingsReturnState === 'paused') {
          this.state = 'paused';
          this.ui.setGameState('paused');
        } else {
          this.state = 'landing';
          this.ui.setGameState('landing');
        }
      },
      onBackToLanding: () => this.goToLanding(),
      onStartGame: () => this.startGame(),
      onResumeGame: () => this.resumeGame(),
      onRestartGame: () => this.startGame(),
      onPauseGame: () => this.pauseGame(),
      onToggleMute: () => this.toggleMute(),
      onToggleReduceShake: () => this.toggleReduceShake(),
      onToggleShowFps: () => this.toggleShowFps(),
      onSetPlatformMode: (mode) => this.setPlatformMode(mode),
      onSetMobileControlScheme: (scheme) => this.setMobileControlScheme(scheme),
      onSetGameMode: (mode) => this.setGameMode(mode),
      onSetSurvivalDuration: (sec) => this.setSurvivalDuration(sec),
      onSetSoloDifficulty: (diff) => this.setSoloDifficulty(diff),
      onSetSkill: (skill) => this.setSkill(skill),
      onActivateSkill: () => {
        if (this.state === 'playing') this.skillQueued = true;
      },
      onConfirmRoadBlocker: (x, z, spanAxis) => {
        this.skills.confirmRoadBlocker(x, z, spanAxis, this.world, this.player, (trauma) =>
          this.chaseCam.addTrauma(trauma),
        );
      },
      onCancelRoadBlocker: () => {
        this.skills.cancelRoadBlockerTargeting();
      },
      onUseItem: () => {
        if (this.state === 'playing') this.itemQueued = true;
      },
      onInteract: () => {
        if (this.state === 'playing') this.interactQueued = true;
      },
      onRingBell: () => {
        this.bellQueued = true;
      },
      onHostRoom: (name) => this.hostRoom(name),
      onJoinRoom: (code, name) => this.joinRoom(code, name),
      onLeaveMpRoom: () => this.leaveMultiplayerRoom(),
      onUpdateMpName: (name) => {
        this.mpName = saveMpName(name);
        this.mp.updateMember({ name: this.mpName });
      },
      onSelectMpColor: (colorId) => {
        this.mpColorId = colorId;
        this.mp.updateMember({ colorId });
      },
      onSelectMpSkill: (skillId) => {
        this.settings.selectedSkill = skillId;
        this.saveAndEmitSettings();
        this.mp.updateMember({ skillId });
      },
      onToggleMpReady: () => {
        const room = this.mp.getRoom();
        const me = room?.players.find((p) => p.id === this.mp.getPlayerId());
        if (!me) return;
        this.mp.updateMember({ ready: !me.ready });
      },
      onSetFareTarget: (fareTarget) => {
        this.mp.setFareTarget(fareTarget);
      },
      onStartMpMatch: () => {
        this.mp.startMatch();
      },
      onBackToMpLobby: () => {
        this.returnToMpLobbyAfterMatch();
      },
    });

    this.sound.setMuted(this.settings.muted);
    this.chaseCam.setReduceShake(this.settings.reduceShake);

    this.bus.on('scoreChanged', ({ delta }) => {
      if (delta > 0 && this.state === 'playing') {
        this.score += delta;
        if (this.sessionMode === 'multiplayer') {
          this.mpPendingScoreDelta += delta;
        }
      }
    });

    this.bus.on('heatChanged', ({ heat }) => {
      this.peakHeat = Math.max(this.peakHeat, heat);
    });

    this.bus.on('itemChanged', (itemHud) => {
      this.latestItemHud = itemHud;
    });

    this.bus.on('fareChanged', (fareHud) => {
      this.latestFareHud = fareHud;
    });

    this.bus.on('floatingText', ({ worldPos, text, kind }) => {
      if (this.state !== 'playing') return;
      this.projVec.copy(worldPos).project(this.chaseCam.camera);
      if (this.projVec.z >= 1) return;
      const sx = (this.projVec.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-this.projVec.y * 0.5 + 0.5) * window.innerHeight;
      if (sx < -40 || sx > window.innerWidth + 40 || sy < -40 || sy > window.innerHeight + 40) {
        return;
      }
      this.ui.spawnFloatingNumber(sx, sy, text, kind);
    });

    this.bindInputListeners();
    this.bus.emit('settingsChanged', this.settings);
    this.pingMonitor.subscribe((snap) => this.ui.updatePing(snap));
    this.pingMonitor.start();
    this.ui.setGameState('landing');

    const inviteRoomCode = normalizeRoomCode(
      new URLSearchParams(window.location.search).get('room'),
    );
    if (inviteRoomCode.length === 4) {
      this.openMultiplayerEntry(inviteRoomCode);
    } else if (!hasSeenTutorial()) {
      this.ui.queueFirstVisitTutorial();
    }

    window.__SIKE_KAR_DEBUG__ = () => ({
      state: this.state,
      sessionMode: this.sessionMode,
      tutorialOpen: this.ui.isTutorialOpen(),
      tutorialSlide: this.ui.getTutorialSlideIndex(),
      tutorialPausedSolo: this.tutorialPausedSolo,
      mpRoomCode: this.mp.getRoom()?.code ?? null,
      mpRivalsCount: this.remotePlayers.getRivalCount(),
      fps: Math.round(this.fps),
      mode: this.settings.selectedMode,
      survivalDuration: this.settings.survivalDuration,
      soloDifficulty: this.settings.soloDifficulty,
      soloLivesLeft: this.soloLivesLeft,
      soloRespawning: this.soloRespawning,
      survivalTime: Number(this.survivalTime.toFixed(2)),
      waitingForInput: this.waitingForInput,
      graceTimer: Number(this.graceTimer.toFixed(2)),
      extractionActive: this.world.isExtractionActive(),
      score: Math.floor(this.score),
      heat: this.police.heatLevel,
      copsJuked: this.police.copsJuked,
      activeCops: this.police.units.filter((u) => !u.destroyed).length,
      chasingCops: this.police.units.filter((u) => !u.destroyed && u.isChasing).length,
      copHp: this.police.units.map((u) => ({
        hp: Math.round(u.hp),
        destroyed: u.destroyed,
        chasing: u.isChasing,
      })),
      bustedProgress: Number(this.police.bustedProgress.toFixed(1)),
      mpHeatLevel: this.mpHeatLevel,
      mpDispatchSecLeft: Number((this.mpDispatchMsLeft / 1000).toFixed(2)),
      mpCopsCount: this.mpCopsSnapshot.length,
      tarPuddles: this.world.tarPuddles.length,
      roadBlockers: this.world.getActiveRoadBlockers().length,
      landmarksCount: this.world.landmarks.length,
      fare: { ...this.latestFareHud, quotaMet: this.objectives.isQuotaMet() },
      equippedItem: { ...this.latestItemHud },
      skill: this.skills.getHudState(
        this.nearestActiveCopDist < 6.0 || this.player.timeSincePoliceHit < 1.2,
      ),
      settings: { ...this.settings },
      touchInput: this.ui.getTouchInput(),
      cameraPos: {
        x: Number(this.chaseCam.camera.position.x.toFixed(2)),
        y: Number(this.chaseCam.camera.position.y.toFixed(2)),
        z: Number(this.chaseCam.camera.position.z.toFixed(2)),
      },
      player: {
        x: Number(this.player.position.x.toFixed(3)),
        y: Number(this.player.position.y.toFixed(3)),
        z: Number(this.player.position.z.toFixed(3)),
        yaw: Number(this.player.yaw.toFixed(4)),
        moveYaw: Number(this.player.moveYaw.toFixed(4)),
        speed: Number(this.player.speed.toFixed(2)),
        rollAngle: Number(this.player.rollAngle.toFixed(4)),
        isDrifting: this.player.isDrifting,
        driftCharge: Number(this.player.driftCharge.toFixed(1)),
        driftCombo: this.player.driftCombo,
        boostTimer: Number(this.player.boostTimer.toFixed(2)),
        accelerateActive: this.player.accelerateActive,
        apexDrifterActive: this.player.apexDrifterActive,
        passiveSuppressed: this.player.passiveSuppressed,
        health: Number(this.player.health.toFixed(1)),
        maxHealth: this.player.maxHealth,
        guardianShield: Number(this.player.guardianShield.toFixed(1)),
        tarExposure: Number(this.player.tarExposure.toFixed(2)),
      },
    });

    requestAnimationFrame((t) => this.loop(t));
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xffe6ba, 0x4d3c33, 0.85);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff0cc, 2.1);
    sun.position.set(55, 82, 42);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 260;
    const d = 115;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);
  }

  private bindInputListeners(): void {
    const syncViewportSize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.chaseCam.camera.aspect = w / h;
      this.chaseCam.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };

    let orientationSyncTimer: number | undefined;
    window.addEventListener('resize', syncViewportSize);
    window.addEventListener('orientationchange', () => {
      syncViewportSize();
      window.clearTimeout(orientationSyncTimer);
      orientationSyncTimer = window.setTimeout(syncViewportSize, 120);
    });

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (
        this.state === 'playing' &&
        (e.code === 'Space' ||
          e.code === 'ArrowUp' ||
          e.code === 'ArrowDown' ||
          e.code === 'ArrowLeft' ||
          e.code === 'ArrowRight')
      ) {
        e.preventDefault();
      }
      this.sound.unlock();
      if (e.repeat) return;

      const code = e.code;

      if (this.ui.isTutorialOpen()) {
        if (code === 'Escape') {
          e.preventDefault();
          this.closeTutorial();
        } else if (code === 'ArrowRight' || code === 'Enter') {
          e.preventDefault();
          if (this.ui.isTutorialLastSlide()) {
            this.closeTutorial();
          } else {
            this.ui.stepTutorial(1);
          }
        } else if (code === 'ArrowLeft') {
          e.preventDefault();
          this.ui.stepTutorial(-1);
        } else if (code === 'Space') {
          e.preventDefault();
        }
        return;
      }

      if (code === 'Space' && this.state === 'playing' && this.ui.isRoadBlockerTargetMode()) {
        e.preventDefault();
        this.ui.confirmPendingRoadBlocker();
        return;
      }

      this.keys.add(code);

      if (code === 'Escape') {
        if (this.ui.isFullMapOpen()) {
          if (this.ui.isRoadBlockerTargetMode()) {
            this.ui.cancelRoadBlockerTargetMode();
          } else {
            this.ui.closeFullMap();
          }
          return;
        }
        if (this.state === 'playing') {
          this.pauseGame();
        } else if (this.state === 'paused' && !this.ui.isMobileGateOpen()) {
          this.resumeGame();
        }
      } else if (code === 'KeyP') {
        if (this.state === 'playing') {
          this.pauseGame();
        } else if (this.state === 'paused' && !this.ui.isMobileGateOpen()) {
          this.resumeGame();
        }
      } else if (code === 'KeyN') {
        this.toggleMute();
      } else if (this.ui.isMobileGateOpen()) {
        return;
      } else if (code === 'KeyM' && this.state === 'playing') {
        this.ui.toggleFullMap();
      } else if (code === 'KeyB' && this.state === 'playing') {
        this.bellQueued = true;
      } else if (code === 'KeyE' && this.state === 'playing') {
        this.skillQueued = true;
      } else if (code === 'KeyQ' && this.state === 'playing') {
        this.itemQueued = true;
      } else if (code === 'KeyF' && this.state === 'playing') {
        this.interactQueued = true;
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('mousedown', (e) => {
      if (
        e.button === 2 &&
        this.state === 'playing' &&
        this.settings.platformMode === 'pc' &&
        !this.ui.isFullMapOpen() &&
        !this.ui.isMobileGateOpen() &&
        !this.ui.isTutorialOpen()
      ) {
        const target = e.target as HTMLElement | null;
        if (target?.closest('button, input, textarea, .radar-frame, .full-map-overlay, .tutorial-overlay')) {
          return;
        }
        this.sound.unlock();
        this.rightMouseDrift = true;
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 2) {
        this.rightMouseDrift = false;
      }
    });
    window.addEventListener('contextmenu', (e) => {
      if (
        this.state === 'playing' &&
        this.settings.platformMode === 'pc' &&
        !this.ui.isFullMapOpen() &&
        !this.ui.isTutorialOpen()
      ) {
        e.preventDefault();
      }
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.rightMouseDrift = false;
      this.ui.clearTransientHolds();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.keys.clear();
        this.rightMouseDrift = false;
        this.ui.clearTransientHolds();
      }
    });
  }

  private openScreen(screen: 'setup' | 'guide' | 'settings' | 'mp_entry' | 'mp_lobby'): void {
    this.state = screen;
    this.ui.setGameState(screen);
  }

  private isMpMatchActive(): boolean {
    return (
      this.sessionMode === 'multiplayer' &&
      (this.state === 'playing' || this.state === 'paused' || this.state === 'settings')
    );
  }

  private bindMultiplayerHandlers(): void {
    this.mp.setHandlers({
      onRoomJoined: (playerId, room) => {
        const me = room.players.find((p) => p.id === playerId);
        if (me) {
          this.mpColorId = me.colorId;
          this.settings.selectedSkill = me.skillId;
          this.saveAndEmitSettings();
        }
        this.ui.setMpEntryState({ connecting: false, error: null });
        this.state = 'mp_lobby';
        this.ui.setGameState('mp_lobby');
        this.ui.renderMpLobby(room, playerId);
      },
      onRoomUpdated: (room) => {
        const localId = this.mp.getPlayerId();
        const me = room.players.find((p) => p.id === localId);
        if (me) {
          this.mpColorId = me.colorId;
        }
        if (this.state === 'mp_lobby') {
          this.ui.renderMpLobby(room, localId);
        } else if (this.isMpMatchActive()) {
          this.remotePlayers.syncRoomMembers(room.players, localId);
        }
      },
      onHostChanged: (hostId) => {
        const localId = this.mp.getPlayerId();
        const room = this.mp.getRoom();
        if (this.state === 'mp_lobby' && room) {
          const note =
            hostId === localId ? 'Previous host left — you are now the Host.' : null;
          this.ui.renderMpLobby(room, localId, note);
        } else if (this.sessionMode === 'multiplayer') {
          this.bus.emit('popup', {
            text: hostId === localId ? 'YOU ARE NOW HOST!' : 'HOST MIGRATED',
            tone: 'gold',
          });
        }
      },
      onPlayerLeft: (playerId, reason) => {
        this.remotePlayers.removePlayer(playerId);
        if (this.isMpMatchActive()) {
          this.bus.emit('popup', {
            text: reason === 'left' ? 'A RIDER LEFT THE ROOM' : 'A RIDER DISCONNECTED',
            tone: 'gold',
          });
        }
      },
      onMatchStarted: (room, spawns, raceState) => {
        this.startMultiplayerMatch(room, spawns, raceState);
      },
      onWorldState: (_serverTime, poses, cops) => {
        if (!this.isMpMatchActive()) {
          return;
        }
        this.remotePlayers.pushWorldState(
          poses,
          this.mp.getPlayerId(),
          this.player.position,
          this.sound,
        );
        this.mpCopsSnapshot = cops;
      },
      onRaceState: (raceState) => {
        if (!this.isMpMatchActive()) {
          return;
        }
        this.applyRaceStateSnapshot(raceState);
      },
      onFareAssigned: (msg) => {
        if (!this.isMpMatchActive()) {
          return;
        }
        this.objectives.setAssignedDropoff(msg.dropoffSpotIndex, this.player);
      },
      onFareDelivered: (msg) => {
        if (this.sessionMode !== 'multiplayer') return;
        this.objectives.onMpFareDelivered(msg.faresDone, msg.bonusScore, this.player);
        this.skills.reduceCooldownByFraction(0.25);
        this.score += msg.bonusScore;
        this.bus.emit('scoreChanged', { score: this.score, delta: 0 });
      },
      onCrateGranted: (msg) => {
        if (this.sessionMode !== 'multiplayer') return;
        this.items.setMpInventory(msg.itemId, msg.ammo, true);
      },
      onItemInventory: (msg) => {
        if (this.sessionMode !== 'multiplayer') return;
        this.items.setMpInventory(msg.itemId, msg.ammo, false);
      },
      onItemUsed: (msg) => {
        if (!this.isMpMatchActive()) {
          return;
        }
        const localId = this.mp.getPlayerId();
        const isLocalOrigin = localId !== null && msg.playerId === localId;
        if (
          !isLocalOrigin &&
          msg.itemId === 'rocket' &&
          !this.remotePlayers.isRivalVisible(msg.playerId)
        ) {
          return;
        }
        this.items.spawnRemoteItemFx(
          msg.itemId,
          msg.x,
          msg.y,
          msg.z,
          msg.yaw,
          this.world,
          this.player,
          (trauma) => this.chaseCam.addTrauma(trauma),
          isLocalOrigin,
        );
      },
      onSkillUsed: (msg) => {
        if (!this.isMpMatchActive()) {
          return;
        }
        if (msg.action === 'invisible') return;
        const localId = this.mp.getPlayerId();
        if (localId && msg.playerId === localId) return;

        // Enforce stealth safety: never spawn VFX or overhead icons for invisible opponents
        const rivalPos = this.remotePlayers.getRivalPosition(msg.playerId);
        if (!rivalPos) return;

        const skillMap: Partial<Record<typeof msg.action, SkillId>> = {
          boom: 'boom',
          jump: 'jump',
          time_trace: 'time_trace',
          tar_start: 'tar',
          apex_drifter: 'godlike_drifter',
        };
        const mappedSkill = skillMap[msg.action];
        if (!mappedSkill) return;

        const dist = rivalPos.distanceTo(this.player.position);
        if (dist <= 75) {
          this.fx.spawnSkillVfx(mappedSkill, rivalPos);
          this.fx.spawnOverheadSkillIcon(mappedSkill, () =>
            this.remotePlayers.getRivalPosition(msg.playerId),
          );
        }

        if (msg.action === 'boom' && dist <= 55) {
          this.fx.spawnBoostBurst(rivalPos, true);
          this.sound.playExplosionBoom();
          if (dist < 14) this.chaseCam.addTrauma(0.32);
        } else if (msg.action === 'jump' && dist <= 40) {
          this.fx.spawnBoostBurst(rivalPos, false);
          this.sound.playJump();
        } else if (msg.action === 'time_trace' && dist <= 55) {
          this.sound.playTimeWarp();
        } else if (msg.action === 'tar_start' && dist <= 45) {
          this.sound.playImpact(0.35);
        } else if (msg.action === 'apex_drifter' && dist <= 55) {
          this.fx.spawnBoostBurst(rivalPos, true);
          this.sound.playBoost(true);
        }
      },
      onTarSpawned: (msg) => {
        if (!this.isMpMatchActive()) {
          return;
        }
        const localId = this.mp.getPlayerId();
        if (localId && msg.ownerId === localId) return;
        this.world.spawnTarPuddle(msg.x, msg.z, 0);
      },
      onRoadBlockerSpawned: (msg) => {
        if (!this.isMpMatchActive()) {
          return;
        }
        const localId = this.mp.getPlayerId();
        if (localId && msg.ownerId === localId) return;
        this.world.spawnRoadBlocker(msg.x, msg.z, msg.spanAxis, msg.durationSec);
        const barrierPos = new THREE.Vector3(msg.x, 0, msg.z);
        if (barrierPos.distanceTo(this.player.position) <= 75) {
          this.fx.spawnSkillVfx('road_blocker', barrierPos);
          if (barrierPos.distanceTo(this.player.position) <= 60) {
            this.sound.playImpact(0.55);
          }
        }
        if (this.remotePlayers.getRivalPosition(msg.ownerId)) {
          this.fx.spawnOverheadSkillIcon('road_blocker', () =>
            this.remotePlayers.getRivalPosition(msg.ownerId),
          );
        }
      },
      onPlayerHit: (msg) => {
        if (!this.isMpMatchActive()) {
          return;
        }
        const localId = this.mp.getPlayerId();
        if (localId && msg.targetId === localId) {
          if (this.mpRespawning) return;
          const jamSec = msg.disableSkillSec ?? 0;
          if (jamSec > 0) {
            this.skills.disableFor(jamSec, this.player);
          }

          if (msg.damage === 0 && msg.slowSec === 0 && jamSec > 0) {
            this.fx.spawnImpactBurst(this.player.position, 10);
            this.chaseCam.addTrauma(0.25);
            this.bus.emit('popup', { text: msg.label, tone: 'danger' });
            return;
          }

          const applied = this.player.applyMpSabotageHit(
            msg.impulseX,
            msg.impulseZ,
            msg.damage,
            msg.slowSec,
            msg.source === 'jammer' ? 0.4 : 0.45,
          );
          if (applied) {
            this.fx.spawnImpactBurst(this.player.position, 14);
            this.chaseCam.addTrauma(0.45);
            if (msg.source === 'jammer') {
              this.sound.playEmpJammer();
            } else {
              this.sound.playImpact(0.85);
            }
            this.bus.emit('popup', { text: msg.label, tone: 'danger' });
          }
          return;
        }

        const rivalPos = this.remotePlayers.getRivalPosition(msg.targetId);
        const jamOnly = msg.damage === 0 && (msg.disableSkillSec ?? 0) > 0;
        if (rivalPos && rivalPos.distanceTo(this.player.position) <= 55) {
          this.fx.spawnImpactBurst(rivalPos, jamOnly ? 10 : 14);
          this.bus.emit('floatingText', {
            worldPos: rivalPos.clone().add(new THREE.Vector3(0, 2.0, 0)),
            text: jamOnly ? 'JAMMED!' : `-${Math.round(msg.damage)}`,
            kind: 'damage',
          });
        }
        if (localId && msg.attackerId === localId) {
          if (jamOnly) {
            this.chaseCam.addTrauma(0.2);
            this.bus.emit('popup', { text: 'RIVAL ABILITIES DISABLED!', tone: 'gold' });
          } else {
            this.sound.playImpact(0.7);
            this.chaseCam.addTrauma(0.25);
            this.bus.emit('popup', {
              text: `${msg.label} -${Math.round(msg.damage)}`,
              tone: 'gold',
            });
          }
        }
      },
      onPlayerBusted: (msg) => {
        if (!this.isMpMatchActive()) {
          return;
        }
        const localId = this.mp.getPlayerId();
        if (localId && msg.playerId === localId) {
          if (this.mpRespawning) return;
          this.mpRespawning = true;
          this.mpRespawnSecLeft = MP_RESPAWN_COOLDOWN_MS / 1000;
          this.mpRespawnReasonLabel = 'BUSTED';
          this.mpBustedProgress = 0;
          this.bus.emit('bustedChanged', { progress: 0 });
          this.player.setWreckedLocked(true);
          this.skills.cancelActiveOnWreck(this.player);
          this.items.clearMpPendingUse();
          this.objectives.dropMpPassengerOnWreck(this.player);
          this.ui.setMpRespawnBanner(true, this.mpRespawnReasonLabel, this.mpRespawnSecLeft);
          this.fx.spawnImpactBurst(this.player.position, 18);
          this.chaseCam.addTrauma(0.55);
          this.bus.emit('popup', { text: 'BUSTED! RESPAWNING IN 3s', tone: 'danger' });
        } else {
          this.bus.emit('popup', { text: 'RIVAL BUSTED BY POLICE!', tone: 'gold' });
        }
      },
      onPoliceEvent: (msg) => {
        if (!this.isMpMatchActive()) {
          return;
        }
        this.mpHeatLevel = msg.heatLevel;
        this.peakHeat = Math.max(this.peakHeat, msg.heatLevel);
        this.bus.emit('heatChanged', { heat: msg.heatLevel });
        const localId = this.mp.getPlayerId();
        if (msg.kind === 'dispatched') {
          this.mpDispatchMsLeft = 0;
          this.bus.emit('graceChanged', { waitingForInput: false, graceSeconds: 0 });
          this.sound.playSirenChirp();
          this.bus.emit('popup', { text: 'POLICE DISPATCHED!', tone: 'danger' });
        } else if (msg.kind === 'heat_up') {
          this.sound.playSirenChirp();
          this.bus.emit('popup', { text: `HEAT LEVEL ${msg.heatLevel}!`, tone: 'danger' });
        } else if (msg.kind === 'cop_wrecked') {
          if (msg.x !== undefined && msg.z !== undefined) {
            const cPos = new THREE.Vector3(msg.x, 0, msg.z);
            if (cPos.distanceTo(this.player.position) <= 65) {
              this.fx.spawnImpactBurst(cPos, 22);
              this.sound.playExplosionBoom();
            }
          }
          if (localId && msg.byPlayerId === localId) {
            this.police.copsDestroyed += 1;
            this.police.copsJuked += 1;
            this.bus.emit('popup', { text: 'COP WRECKED! +400', tone: 'gold' });
          }
        } else if (msg.kind === 'cop_juked') {
          if (msg.x !== undefined && msg.z !== undefined) {
            const cPos = new THREE.Vector3(msg.x, 0, msg.z);
            if (cPos.distanceTo(this.player.position) <= 65) {
              this.fx.spawnImpactBurst(cPos, 16);
              this.sound.playJuke();
            }
          }
          if (localId && msg.byPlayerId === localId) {
            this.police.copsJuked += 1;
            this.bus.emit('popup', { text: 'COP JUKED! +300', tone: 'gold' });
          }
        }
      },
      onPlayerRespawned: (msg) => {
        if (this.sessionMode !== 'multiplayer') return;
        const localId = this.mp.getPlayerId();
        if (localId && msg.playerId === localId) {
          this.mpRespawning = false;
          this.mpRespawnSecLeft = 0;
          this.mpBustedProgress = 0;
          this.bus.emit('bustedChanged', { progress: 0 });
          this.ui.setMpRespawnBanner(false);
          this.player.resetAt(msg.x, msg.z, msg.yaw);
          this.player.clearSabotageEffects();
          this.skills.onRespawn(this.player);
          this.items.clearMpPendingUse();
          this.player.grantSpawnProtection(msg.protectionMs / 1000);
          this.mpSpawnProtectUntilMs = performance.now() + msg.protectionMs;
          this.chaseCam.reset(this.player.position, this.player.yaw);
          this.sound.playPickup();
          this.bus.emit('popup', { text: 'RESPAWNED · SPAWN SHIELD', tone: 'heal' });
        }
      },
      onMatchEnded: (msg) => {
        if (this.sessionMode !== 'multiplayer') return;
        this.mpRespawning = false;
        this.mpRespawnSecLeft = 0;
        this.mpBustedProgress = 0;
        this.mpPendingScoreDelta = 0;
        this.mpCopsSnapshot = [];
        this.skills.setMultiplayerHook(null);
        this.skills.cancelActiveOnWreck(this.player);
        this.ui.closeFullMap();
        this.items.clearMpPendingUse();
        this.police.reset();
        this.ui.setMpRespawnBanner(false);
        this.player.setWreckedLocked(false);
        this.sound.updateContinuous(0.016, 0, 0, 999, false);
        this.ui.syncCopHealthBars([]);
        this.ui.syncRemoteNameplates([]);
        this.remotePlayers.clear();

        const localId = this.mp.getPlayerId();
        const myStanding = msg.standings.find((s) => s.id === localId);
        this.state = 'gameover';
        this.ui.setGameState('gameover', {
          score: myStanding?.score ?? this.score,
          survivalTime: msg.durationSec,
          bestDrift: this.player.bestDriftScore,
          copsJuked: this.police.copsJuked,
          peakHeat: this.peakHeat,
          faresDone: myStanding?.faresDone ?? this.objectives.faresCompleted,
          faresRequired: msg.fareTarget,
          mode: 'infinite',
          reason: 'mp_match_over',
          isMultiplayer: true,
          mpReason: msg.reason,
          mpWinnerId: msg.winnerId,
          mpLocalPlayerId: localId,
          mpStandings: msg.standings,
          mpTargetFares: msg.fareTarget,
        });
      },
      onServerError: (_code, message) => {
        if (this.state === 'mp_entry') {
          this.ui.setMpEntryState({ connecting: false, error: message });
        } else if (this.state === 'mp_lobby') {
          const room = this.mp.getRoom();
          if (room) {
            this.ui.renderMpLobby(room, this.mp.getPlayerId(), message);
          }
        }
      },
      onDisconnected: (reason) => {
        this.exitMultiplayerToEntry(reason);
      },
    });
  }

  private openMultiplayerEntry(prefillCode?: string): void {
    this.sessionMode = 'solo';
    this.ui.setSessionMode('solo');
    this.remotePlayers.clear();
    void this.pingMonitor.probeNow();
    this.ui.setMpEntryState({
      defaultName: this.mpName,
      prefillCode,
      connecting: false,
      error: null,
    });
    this.openScreen('mp_entry');
  }

  private async hostRoom(rawName: string): Promise<void> {
    this.mpName = saveMpName(rawName);
    this.ui.setMpEntryState({ connecting: true, error: null });
    try {
      await this.mp.createRoom(this.mpName, this.mpColorId, this.settings.selectedSkill);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to connect to multiplayer server.';
      this.ui.setMpEntryState({ connecting: false, error: msg });
    }
  }

  private async joinRoom(rawCode: string, rawName: string): Promise<void> {
    const code = normalizeRoomCode(rawCode);
    if (code.length !== 4) {
      this.ui.setMpEntryState({
        connecting: false,
        error: 'Enter a 4-letter room code first.',
      });
      return;
    }
    this.mpName = saveMpName(rawName);
    this.ui.setMpEntryState({ connecting: true, error: null });
    try {
      await this.mp.joinRoom(code, this.mpName, this.mpColorId, this.settings.selectedSkill);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to connect to multiplayer server.';
      this.ui.setMpEntryState({ connecting: false, error: msg });
    }
  }

  private applyRaceStateSnapshot(raceState: RaceStateSnapshot): void {
    const localId = this.mp.getPlayerId();
    const room = this.mp.getRoom();
    const fareTarget = room?.fareTarget ?? 5;

    this.objectives.syncSharedPickups(raceState.pickups);
    this.items.syncSharedCrates(raceState.crates);
    this.remotePlayers.syncRaceStates(raceState.players);
    this.ui.renderMpScoreboard(raceState.players, localId, fareTarget);

    this.mpHeatLevel = raceState.heatLevel;
    this.peakHeat = Math.max(this.peakHeat, raceState.heatLevel);
    this.bus.emit('heatChanged', { heat: raceState.heatLevel });
    this.mpDispatchMsLeft = raceState.policeDispatchMsLeft;
    this.bus.emit('graceChanged', {
      waitingForInput: false,
      graceSeconds: raceState.policeDispatchMsLeft / 1000,
    });

    const me = localId ? raceState.players.find((p) => p.id === localId) : undefined;
    if (me) {
      if (me.score > this.score) {
        this.score = me.score;
        this.bus.emit('scoreChanged', { score: this.score, delta: 0 });
      }
      if (me.respawning && this.mpRespawning) {
        this.mpRespawnSecLeft = Math.min(this.mpRespawnSecLeft, me.respawnMsLeft / 1000);
      }
      this.mpBustedProgress = me.respawning ? 0 : (me.bustedProgress ?? 0);
      this.bus.emit('bustedChanged', { progress: this.mpBustedProgress });
      this.skills.setRoleModelWantedSec(me.respawning ? 0 : (me.roleModelWantedSec ?? 0));
    }

    for (const p of raceState.players) {
      const isWanted = !p.respawning && (p.roleModelWantedSec ?? 0) > 0.05;
      const wasWanted = this.prevRoleModelWanted.get(p.id) ?? false;
      this.prevRoleModelWanted.set(p.id, isWanted);
      if (!wasWanted && isWanted) {
        if (localId && p.id === localId) {
          this.fx.spawnSkillVfx('role_model', this.player.position);
          this.fx.spawnOverheadSkillIcon('role_model', () => this.player.position);
          this.sound.playSirenChirp();
        } else {
          const rivalPos = this.remotePlayers.getRivalPosition(p.id);
          if (rivalPos) {
            this.fx.spawnSkillVfx('role_model', rivalPos);
            this.fx.spawnOverheadSkillIcon('role_model', () =>
              this.remotePlayers.getRivalPosition(p.id),
            );
          }
        }
      }
    }
  }

  private startMultiplayerMatch(
    room: RoomSnapshot,
    spawns: Record<string, SpawnPoint>,
    raceState: RaceStateSnapshot,
  ): void {
    this.sound.unlock();
    const localId = this.mp.getPlayerId();
    const localPlayer = room.players.find((p) => p.id === localId);

    this.sessionMode = 'multiplayer';
    this.ui.setSessionMode('multiplayer', room.fareTarget);

    this.score = 0;
    this.survivalTime = 0;
    this.survivalScoreAccum = 0;
    this.peakHeat = 1;
    this.nearestActiveCopDist = Infinity;
    this.waitingForInput = false;
    this.graceTimer = 0;
    this.bellSeq = 0;
    this.lastPoseSentMs = 0;
    this.mpRespawning = false;
    this.mpRespawnSecLeft = 0;
    this.soloRespawning = false;
    this.soloRespawnSecLeft = 0;
    this.rightMouseDrift = false;
    this.mpSpawnProtectUntilMs = 0;
    this.mpCopsSnapshot = [];
    this.mpHeatLevel = raceState.heatLevel ?? 1;
    this.mpDispatchMsLeft = raceState.policeDispatchMsLeft ?? 15000;
    this.mpBustedProgress = 0;
    this.mpPendingScoreDelta = 0;
    this.lastScoreReportSentMs = 0;
    this.prevRoleModelWanted.clear();
    this.skillQueued = false;
    this.itemQueued = false;
    this.interactQueued = false;
    this.bellQueued = false;

    this.fx.reset();
    this.world.resetDynamicState();
    this.police.reset();
    this.ui.closeFullMap();
    this.items.resetMultiplayer(raceState.crates);
    this.objectives.resetMultiplayer(room.fareTarget, raceState.pickups, this.player);

    const skillId = localPlayer?.skillId ?? this.settings.selectedSkill;
    this.settings.selectedSkill = skillId;
    this.saveAndEmitSettings();
    this.player.configurePassive(skillId);
    this.skills.reset(skillId);
    this.skills.setMultiplayerHook((action, x, y, z, yaw, durationMs) => {
      this.mp.sendSkillAction(action, x, y, z, yaw, durationMs);
    });

    const color = getColorOption(localPlayer?.colorId ?? this.mpColorId);
    this.sikeKarMesh.setAccentColor(color.frameHex);

    const spawn = (localId ? spawns[localId] : undefined) ?? {
      slotIndex: 0,
      x: 0,
      y: 0,
      z: 38,
      yaw: 0,
    };
    this.player.resetAt(spawn.x, spawn.z, spawn.yaw);
    this.remotePlayers.clear();
    this.remotePlayers.syncRoomMembers(room.players, localId, spawns);
    this.chaseCam.reset(this.player.position, this.player.yaw);
    this.ui.resetScoreDisplay();
    this.ui.syncCopHealthBars([]);
    this.ui.setMpRespawnBanner(false);
    this.applyRaceStateSnapshot(raceState);

    this.bus.emit('extractionChanged', { active: false, distMeters: 0, quotaMet: false, faresLeft: 0 });
    this.bus.emit('perimeterWarning', { active: false, secondsLeft: 5 });
    this.bus.emit('repairProgress', { active: false, progress: 0 });

    this.state = 'playing';
    this.ui.setGameState('playing');
    this.bus.emit('popup', {
      text: `ROOM ${room.code} · FIRST TO ${room.fareTarget} FARES`,
      tone: 'gold',
    });
    this.sound.playBell();
    this.sikeKarMesh.triggerBellAnimation();
  }

  private returnToMpLobbyAfterMatch(): void {
    const room = this.mp.getRoom();
    const localId = this.mp.getPlayerId();
    if (!room || !this.mp.isConnected()) {
      this.exitMultiplayerToEntry('Disconnected from room.');
      return;
    }

    this.mpRespawning = false;
    this.mpRespawnSecLeft = 0;
    this.soloRespawning = false;
    this.soloRespawnSecLeft = 0;
    this.rightMouseDrift = false;
    this.mpSpawnProtectUntilMs = 0;
    this.mpCopsSnapshot = [];
    this.mpBustedProgress = 0;
    this.mpDispatchMsLeft = 0;
    this.mpPendingScoreDelta = 0;
    this.lastScoreReportSentMs = 0;
    this.prevRoleModelWanted.clear();
    this.skills.setMultiplayerHook(null);
    this.player.configurePassive(this.getSoloEffectiveSkill());
    this.skills.reset(this.getSoloEffectiveSkill());
    this.police.reset();
    this.remotePlayers.clear();
    this.sessionMode = 'solo';
    this.ui.setSessionMode('solo');
    const maxLives = livesForSoloDifficulty(this.settings.soloDifficulty);
    this.soloLivesLeft = maxLives;
    this.ui.setMpRespawnBanner(false);
    this.ui.updateSoloLives(this.soloLivesLeft, maxLives);
    this.sikeKarMesh.setAccentColor(0x1e6b4a);
    this.fx.reset();
    this.world.resetDynamicState();
    this.player.reset();
    this.items.reset('infinite');
    this.objectives.reset(0, this.player);
    this.bus.emit('bustedChanged', { progress: 0 });
    this.ui.syncCopHealthBars([]);
    this.ui.syncRemoteNameplates([]);
    this.state = 'mp_lobby';
    this.ui.setGameState('mp_lobby');
    this.ui.renderMpLobby(room, localId);
  }

  private leaveMultiplayerRoom(): void {
    this.mp.leaveRoom();
    if (window.location.search.includes('room=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    this.goToLanding();
  }

  private exitMultiplayerToEntry(reason: string): void {
    this.mpRespawning = false;
    this.mpRespawnSecLeft = 0;
    this.soloRespawning = false;
    this.soloRespawnSecLeft = 0;
    this.rightMouseDrift = false;
    this.mpSpawnProtectUntilMs = 0;
    this.mpCopsSnapshot = [];
    this.mpBustedProgress = 0;
    this.mpDispatchMsLeft = 0;
    this.mpPendingScoreDelta = 0;
    this.lastScoreReportSentMs = 0;
    this.prevRoleModelWanted.clear();
    this.skills.setMultiplayerHook(null);
    this.player.configurePassive(this.getSoloEffectiveSkill());
    this.skills.reset(this.getSoloEffectiveSkill());
    this.police.reset();
    this.sound.updateContinuous(0.016, 0, 0, 999, false);
    this.remotePlayers.clear();
    this.sessionMode = 'solo';
    this.ui.setSessionMode('solo');
    const maxLives = livesForSoloDifficulty(this.settings.soloDifficulty);
    this.soloLivesLeft = maxLives;
    this.ui.setMpRespawnBanner(false);
    this.ui.updateSoloLives(this.soloLivesLeft, maxLives);
    this.sikeKarMesh.setAccentColor(0x1e6b4a);
    this.fx.reset();
    this.world.resetDynamicState();
    this.player.reset();
    this.items.reset(this.settings.selectedMode);
    this.objectives.reset(0, this.player);
    this.bus.emit('bustedChanged', { progress: 0 });
    this.ui.syncCopHealthBars([]);
    this.ui.syncRemoteNameplates([]);
    this.state = 'mp_entry';
    this.ui.setGameState('mp_entry');
    this.ui.setMpEntryState({
      defaultName: this.mpName,
      connecting: false,
      error: reason,
    });
  }

  private goToLanding(): void {
    this.mpRespawning = false;
    this.mpRespawnSecLeft = 0;
    this.soloRespawning = false;
    this.soloRespawnSecLeft = 0;
    this.rightMouseDrift = false;
    this.mpSpawnProtectUntilMs = 0;
    this.mp.disconnect();
    this.prevRoleModelWanted.clear();
    this.remotePlayers.clear();
    this.sessionMode = 'solo';
    this.ui.setSessionMode('solo');
    const maxLives = livesForSoloDifficulty(this.settings.soloDifficulty);
    this.soloLivesLeft = maxLives;
    this.ui.setMpRespawnBanner(false);
    this.ui.updateSoloLives(this.soloLivesLeft, maxLives);
    this.sikeKarMesh.setAccentColor(0x1e6b4a);
    this.sound.updateContinuous(0.016, 0, 0, 999, false);
    this.ui.closeFullMap();
    const soloSkill = this.getSoloEffectiveSkill();
    this.fx.reset();
    this.world.resetDynamicState();
    this.player.configurePassive(soloSkill);
    this.player.reset();
    this.police.reset();
    this.skills.reset(soloSkill);
    this.skills.setMultiplayerHook(null);
    this.mpCopsSnapshot = [];
    this.mpBustedProgress = 0;
    this.objectives.reset(0, this.player);
    this.items.reset(this.settings.selectedMode);
    this.items.setCratesVisible(true);
    this.ui.syncCopHealthBars([]);
    this.ui.syncRemoteNameplates([]);
    this.state = 'landing';
    this.ui.setGameState('landing');
  }

  private getSoloEffectiveSkill(): SkillId {
    return isMpOnlySkill(this.settings.selectedSkill) ? 'boom' : this.settings.selectedSkill;
  }

  private startGame(): void {
    this.mpRespawning = false;
    this.mpRespawnSecLeft = 0;
    this.soloRespawning = false;
    this.soloRespawnSecLeft = 0;
    this.rightMouseDrift = false;
    this.mpSpawnProtectUntilMs = 0;
    this.mp.disconnect();
    this.prevRoleModelWanted.clear();
    this.remotePlayers.clear();
    this.sessionMode = 'solo';
    this.ui.setSessionMode('solo');
    const maxLives = livesForSoloDifficulty(this.settings.soloDifficulty);
    this.soloLivesLeft = maxLives;
    this.ui.setMpRespawnBanner(false);
    this.ui.updateSoloLives(this.soloLivesLeft, maxLives);
    this.sikeKarMesh.setAccentColor(0x1e6b4a);
    this.sound.unlock();
    this.score = 0;
    this.survivalTime = 0;
    this.survivalScoreAccum = 0;
    this.peakHeat = 1;
    this.nearestActiveCopDist = Infinity;
    this.waitingForInput = true;
    this.graceTimer = 10;
    this.dispatchAnnounced = false;
    this.extractionAnnounced = false;
    this.skillQueued = false;
    this.itemQueued = false;
    this.interactQueued = false;
    this.bellQueued = false;

    const requiredFares =
      this.settings.selectedMode === 'survival'
        ? requiredFaresForDuration(this.settings.survivalDuration)
        : 0;

    const soloSkill = this.getSoloEffectiveSkill();
    this.ui.closeFullMap();
    this.fx.reset();
    this.world.resetDynamicState();
    this.player.configurePassive(soloSkill);
    this.player.reset();
    this.police.reset();
    this.skills.reset(soloSkill);
    this.skills.setMultiplayerHook(null);
    this.mpCopsSnapshot = [];
    this.mpBustedProgress = 0;
    this.objectives.reset(requiredFares, this.player);
    this.items.reset(this.settings.selectedMode);
    this.chaseCam.reset(this.player.position, this.player.yaw);
    this.ui.resetScoreDisplay();
    this.ui.syncCopHealthBars([]);

    this.bus.emit('graceChanged', { waitingForInput: true, graceSeconds: 10 });
    this.bus.emit('extractionChanged', { active: false, distMeters: 0, quotaMet: false, faresLeft: 0 });
    this.bus.emit('perimeterWarning', { active: false, secondsLeft: 5 });
    this.bus.emit('repairProgress', { active: false, progress: 0 });

    this.state = 'playing';
    this.ui.setGameState('playing');
    const startText =
      this.settings.selectedMode === 'survival'
        ? `SURVIVE ${this.settings.survivalDuration / 60}M + ${requiredFares} FARE${requiredFares > 1 ? 'S' : ''}!`
        : 'OUTRUN THE POLICE!';
    this.bus.emit('popup', { text: startText, tone: 'gold' });
    this.sound.playBell();
    this.sikeKarMesh.triggerBellAnimation();
  }

  private openTutorial(): void {
    this.rightMouseDrift = false;
    this.keys.clear();
    this.bellQueued = false;
    this.skillQueued = false;
    this.itemQueued = false;
    this.interactQueued = false;
    if (this.state === 'playing') {
      this.skills.cancelRoadBlockerTargeting();
      this.ui.closeFullMap();
      if (this.sessionMode === 'solo') {
        this.tutorialPausedSolo = true;
        this.sound.updateContinuous(0.016, 0, 0, 999, false);
      }
    }
    this.ui.openTutorial(0);
  }

  private closeTutorial(): void {
    markTutorialSeen();
    this.ui.closeTutorial();
    if (this.tutorialPausedSolo) {
      this.tutorialPausedSolo = false;
      if (this.state === 'playing' && !this.ui.isMobileGateOpen()) {
        this.lastTimestamp = performance.now();
      }
    }
  }

  private pauseGame(): void {
    if (this.state !== 'playing') return;
    this.tutorialPausedSolo = false;
    this.rightMouseDrift = false;
    this.skills.cancelRoadBlockerTargeting();
    this.ui.closeFullMap();
    this.state = 'paused';
    this.sound.updateContinuous(0.016, 0, 0, 999, false);
    this.ui.setGameState('paused');
  }

  private resumeGame(): void {
    if (this.state !== 'paused' || this.ui.isMobileGateOpen()) return;
    this.state = 'playing';
    this.lastTimestamp = performance.now();
    this.ui.setGameState('playing');
  }

  private triggerGameOver(reason: GameOverReason): void {
    this.tutorialPausedSolo = false;
    this.rightMouseDrift = false;
    this.soloRespawning = false;
    this.soloRespawnSecLeft = 0;
    this.ui.setMpRespawnBanner(false);
    this.skills.cancelRoadBlockerTargeting();
    this.ui.closeFullMap();
    this.state = 'gameover';
    this.sound.updateContinuous(0.016, 0, 0, 999, false);
    this.ui.syncCopHealthBars([]);
    if (reason === 'survived') {
      this.score += 1000;
      this.sound.playJuke();
    }
    this.ui.setGameState('gameover', {
      score: this.score,
      survivalTime: this.survivalTime,
      bestDrift: this.player.bestDriftScore,
      copsJuked: this.police.copsJuked,
      peakHeat: this.peakHeat,
      faresDone: this.objectives.faresCompleted,
      faresRequired: this.objectives.requiredFares,
      mode: this.settings.selectedMode,
      reason,
    });
  }

  private saveAndEmitSettings(): void {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
    this.bus.emit('settingsChanged', this.settings);
  }

  private toggleMute(): void {
    this.settings.muted = !this.settings.muted;
    this.sound.setMuted(this.settings.muted);
    this.saveAndEmitSettings();
  }

  private toggleReduceShake(): void {
    this.settings.reduceShake = !this.settings.reduceShake;
    this.chaseCam.setReduceShake(this.settings.reduceShake);
    this.saveAndEmitSettings();
  }

  private toggleShowFps(): void {
    this.settings.showFps = !this.settings.showFps;
    this.saveAndEmitSettings();
    if (this.settings.showFps) {
      this.ui.updateFps(this.fps);
    }
  }

  private setPlatformMode(mode: PlatformMode): void {
    this.settings.platformMode = mode;
    const maxDpr = mode === 'mobile' ? 1.75 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxDpr));
    this.saveAndEmitSettings();
  }

  private setMobileControlScheme(scheme: MobileControlScheme): void {
    this.settings.mobileControlScheme = scheme;
    this.saveAndEmitSettings();
  }

  private setGameMode(mode: GameMode): void {
    this.settings.selectedMode = mode;
    this.saveAndEmitSettings();
  }

  private setSurvivalDuration(sec: SurvivalDurationSec): void {
    this.settings.survivalDuration = sec;
    this.saveAndEmitSettings();
  }

  private setSoloDifficulty(diff: SoloDifficulty): void {
    this.settings.soloDifficulty = diff;
    this.saveAndEmitSettings();
  }

  private pickSafestSoloRespawnPoint(): RespawnPoint {
    let bestSpot = MP_RESPAWN_POINTS[0];
    let bestMinDist = -1;
    for (const pt of MP_RESPAWN_POINTS) {
      let minDist = Infinity;
      for (const cop of this.police.units) {
        if (cop.destroyed) continue;
        const d = Math.hypot(cop.pos.x - pt.x, cop.pos.z - pt.z);
        if (d < minDist) minDist = d;
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestSpot = pt;
      }
    }
    return bestSpot;
  }

  private beginSoloRespawn(reasonLabel: string): void {
    const maxLives = livesForSoloDifficulty(this.settings.soloDifficulty);
    this.soloLivesLeft = Math.max(0, this.soloLivesLeft - 1);
    this.soloRespawning = true;
    this.soloRespawnSecLeft = MP_RESPAWN_COOLDOWN_MS / 1000;
    this.soloRespawnReasonLabel = reasonLabel;
    this.rightMouseDrift = false;
    this.player.setWreckedLocked(true);
    this.skills.cancelActiveOnWreck(this.player);
    this.ui.closeFullMap();
    this.objectives.dropSoloPassengerOnWreck(this.player);
    this.police.onPlayerRespawn();
    this.ui.updateSoloLives(this.soloLivesLeft, maxLives);
    this.ui.setMpRespawnBanner(true, this.soloRespawnReasonLabel, this.soloRespawnSecLeft);
    this.fx.spawnImpactBurst(this.player.position, 18);
    this.chaseCam.addTrauma(0.55);
    this.bus.emit('popup', {
      text: `${reasonLabel}! ${this.soloLivesLeft} ${this.soloLivesLeft === 1 ? 'LIFE' : 'LIVES'} LEFT`,
      tone: 'danger',
    });
  }

  private finishSoloRespawn(): void {
    const spot = this.pickSafestSoloRespawnPoint();
    this.soloRespawning = false;
    this.soloRespawnSecLeft = 0;
    this.ui.setMpRespawnBanner(false);
    this.player.respawnAt(spot.x, spot.z, spot.yaw);
    this.player.clearSabotageEffects();
    this.skills.onRespawn(this.player);
    this.player.grantSpawnProtection(3.0);
    this.police.onPlayerRespawn();
    this.chaseCam.reset(this.player.position, this.player.yaw);
    this.sound.playPickup();
    this.bus.emit('popup', { text: 'RESPAWNED · 3s SPAWN SHIELD', tone: 'heal' });
  }

  private setSkill(skill: SkillId): void {
    this.settings.selectedSkill = skill;
    this.saveAndEmitSettings();
  }

  private sampleInput(): InputState {
    const touch = this.ui.getTouchInput();

    let throttle = Math.max(
      this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0,
      touch.throttle,
    );
    let brake = Math.max(
      this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0,
      touch.brake,
    );
    let steer = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) steer += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) steer -= 1;
    if (Math.abs(touch.steer) > 0.01) {
      steer = touch.steer;
    }

    if (this.ui.isFullMapOpen()) {
      this.rightMouseDrift = false;
    }

    let drift =
      this.keys.has('Space') ||
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.rightMouseDrift ||
      touch.drift;
    if (this.ui.isRoadBlockerTargetMode()) {
      drift = false;
    }
    const lookBack = this.keys.has('KeyC') || touch.lookBack;
    let bellPressed = this.bellQueued;
    this.bellQueued = false;
    let skillPressed = this.skillQueued;
    this.skillQueued = false;
    const accelHeld = touch.accelHeld;
    let itemPressed = this.itemQueued;
    this.itemQueued = false;
    let interactPressed = this.interactQueued;
    this.interactQueued = false;

    const gp = navigator.getGamepads?.()?.[0];
    if (gp) {
      const dead = (v: number) => (Math.abs(v) < 0.18 ? 0 : v);
      const ax = dead(gp.axes[0] ?? 0);
      if (ax !== 0) steer = -ax;
      if ((gp.buttons[7]?.value ?? 0) > 0.1) throttle = gp.buttons[7].value;
      if ((gp.buttons[6]?.value ?? 0) > 0.1) brake = gp.buttons[6].value;
      if (gp.buttons[0]?.pressed || gp.buttons[1]?.pressed) drift = true;

      const gpBell = Boolean(gp.buttons[2]?.pressed);
      if (gpBell && !this.prevGamepadBell) bellPressed = true;
      this.prevGamepadBell = gpBell;

      const gpSkill = Boolean(gp.buttons[3]?.pressed || gp.buttons[5]?.pressed);
      if (gpSkill && !this.prevGamepadSkill) skillPressed = true;
      this.prevGamepadSkill = gpSkill;

      const gpItem = Boolean(gp.buttons[4]?.pressed);
      if (gpItem && !this.prevGamepadItem) itemPressed = true;
      this.prevGamepadItem = gpItem;

      const gpInteract = Boolean(gp.buttons[2]?.pressed);
      if (gpInteract && !this.prevGamepadInteract) interactPressed = true;
      this.prevGamepadInteract = gpInteract;

      const gpPause = Boolean(gp.buttons[9]?.pressed);
      if (gpPause && !this.prevGamepadPause) {
        if (this.state === 'playing') this.pauseGame();
        else if (this.state === 'paused') this.resumeGame();
      }
      this.prevGamepadPause = gpPause;
    }

    return {
      throttle,
      brake,
      steer,
      drift,
      lookBack,
      bellPressed,
      skillPressed,
      accelHeld,
      itemPressed,
      interactPressed,
    };
  }

  private loop(now: number): void {
    requestAnimationFrame((t) => this.loop(t));

    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTimestamp) / 1000));
    this.lastTimestamp = now;
    this.fps = THREE.MathUtils.lerp(this.fps, 1 / rawDt, 0.1);
    if (this.settings.showFps) {
      this.fpsUiAccum += rawDt;
      if (this.fpsUiAccum >= 0.25) {
        this.fpsUiAccum = 0;
        this.ui.updateFps(this.fps);
      }
    }

    if (
      this.state === 'landing' ||
      this.state === 'setup' ||
      this.state === 'mp_entry' ||
      this.state === 'mp_lobby' ||
      this.state === 'guide' ||
      (this.state === 'settings' && this.sessionMode === 'solo')
    ) {
      this.elapsedTime += rawDt;
      this.world.update(rawDt, this.elapsedTime, this.player.position);
      this.sikeKarMesh.updateVisuals(rawDt, 0, 0, this.player.rollAngle, 0, 0);
      this.chaseCam.updateTitleOrbit(rawDt, this.player.position);
      this.renderer.render(this.scene, this.chaseCam.camera);
      return;
    }

    if (
      this.state === 'gameover' ||
      (this.state === 'paused' && this.sessionMode === 'solo') ||
      (this.tutorialPausedSolo && this.state === 'playing' && this.sessionMode === 'solo')
    ) {
      this.renderer.render(this.scene, this.chaseCam.camera);
      return;
    }

    const isMp = this.sessionMode === 'multiplayer';
    const mpOverlayOpen = isMp && (this.state === 'paused' || this.state === 'settings');
    const inputSuppressed = mpOverlayOpen || this.ui.isMobileGateOpen() || this.ui.isTutorialOpen();
    const timeScale = isMp ? 1 : this.fx.getTimeScale();
    const dt = rawDt * timeScale;
    this.elapsedTime += dt;

    const rawInput = inputSuppressed
      ? {
          throttle: 0,
          brake: 0,
          steer: 0,
          drift: false,
          lookBack: false,
          bellPressed: false,
          skillPressed: false,
          accelHeld: false,
          itemPressed: false,
          interactPressed: false,
        }
      : this.sampleInput();
    const input = rawInput;

    if (isMp) {
      this.survivalTime += rawDt;
    } else if (this.soloRespawning) {
      this.soloRespawnSecLeft = Math.max(0, this.soloRespawnSecLeft - rawDt);
      if (this.soloRespawnSecLeft <= 0) {
        this.finishSoloRespawn();
      } else {
        this.ui.setMpRespawnBanner(true, this.soloRespawnReasonLabel, this.soloRespawnSecLeft);
      }
    } else {
      if (
        this.waitingForInput &&
        (input.throttle > 0.05 ||
          input.brake > 0.05 ||
          Math.abs(input.steer) > 0.05 ||
          input.drift ||
          input.skillPressed ||
          input.accelHeld ||
          input.itemPressed ||
          input.interactPressed)
      ) {
        this.waitingForInput = false;
      }

      if (!this.waitingForInput) {
        this.survivalTime += rawDt;
        this.survivalScoreAccum += rawDt * 15;
        if (this.survivalScoreAccum >= 1) {
          const whole = Math.floor(this.survivalScoreAccum);
          this.survivalScoreAccum -= whole;
          this.score += whole;
          this.bus.emit('scoreChanged', { score: this.score, delta: 0 });
        }

        if (this.graceTimer > 0) {
          this.graceTimer = Math.max(0, this.graceTimer - rawDt);
          if (this.graceTimer <= 0 && !this.dispatchAnnounced) {
            this.dispatchAnnounced = true;
            this.bus.emit('popup', { text: 'POLICE DISPATCHED!', tone: 'danger' });
          }
        }
      }

      this.bus.emit('graceChanged', {
        waitingForInput: this.waitingForInput,
        graceSeconds: this.graceTimer,
      });
    }

    const isRespawning = this.mpRespawning || this.soloRespawning;
    if (input.bellPressed) {
      this.bellSeq += 1;
      this.sound.playBell();
      this.sikeKarMesh.triggerBellAnimation();
    }
    if (input.skillPressed && !isRespawning) {
      this.skills.tryActivate(
        this.player,
        this.police,
        this.world,
        this.nearestActiveCopDist,
        (trauma) => this.chaseCam.addTrauma(trauma),
      );
    }
    if (input.itemPressed) {
      if (!isMp && !this.soloRespawning) {
        this.items.tryUseEquippedItem(this.player, this.police, this.world, (trauma) =>
          this.chaseCam.addTrauma(trauma),
        );
      } else if (isMp && !this.mpRespawning) {
        this.items.tryUseEquippedItemMp(this.player, this.world, (x, y, z, yaw) => {
          this.mp.useItem(x, y, z, yaw);
        });
      }
    }

    const canUseControls = !isRespawning && !this.ui.isRoadBlockerTargetMode();
    this.skills.updateAccelerate(
      dt,
      canUseControls && input.drift,
      input.steer,
      input.brake,
      this.player,
      canUseControls && input.accelHeld,
    );

    const { driftSlipRatio, outOfBounds } = this.player.update(dt, input, this.world, {
      onImpact: (strength, pos) => {
        this.fx.spawnImpactBurst(pos, 10);
        if (!isMp) this.fx.triggerHitStop(55, 0.08);
        this.chaseCam.addTrauma(0.25 + strength * 0.45);
      },
      onDriftSpark: (pos, superTier) => {
        this.fx.spawnDriftSparks(pos, superTier);
      },
      onBoostBurst: (pos, superTier) => {
        this.fx.spawnBoostBurst(pos, superTier);
        this.chaseCam.addTrauma(superTier ? 0.25 : 0.15);
      },
      onPropKnocked: (pos) => {
        this.fx.spawnImpactBurst(pos, 6);
        this.chaseCam.addTrauma(0.1);
      },
      onCrateShatter: (pos) => {
        this.fx.spawnImpactBurst(pos, 14);
        this.chaseCam.addTrauma(0.24);
      },
      onJumpLand: (pos) => {
        this.fx.spawnImpactBurst(pos, 8);
        this.chaseCam.addTrauma(0.14);
      },
      onBigDrift: (tier) => {
        if (!isMp) this.fx.triggerHitStop(tier >= 4 ? 42 : 28, 0.14);
        this.chaseCam.addTrauma(tier >= 4 ? 0.28 : 0.18);
      },
      onApexDriftExit: (tier) => {
        this.skills.onApexDriftExit(tier, this.player, (trauma) => this.chaseCam.addTrauma(trauma));
      },
      onLaphetYayCollected: () => {
        this.skills.reduceCooldownByFraction(0.4);
      },
      onSkidPoint: (wheels, intensity) => {
        this.fx.addSkidMarks(wheels, this.player.yaw, intensity);
      },
    });

    if (isMp) {
      this.player.position.x = THREE.MathUtils.clamp(
        this.player.position.x,
        -WORLD_HALF_SIZE,
        WORLD_HALF_SIZE,
      );
      this.player.position.z = THREE.MathUtils.clamp(
        this.player.position.z,
        -WORLD_HALF_SIZE,
        WORLD_HALF_SIZE,
      );
    }

    let policeNearestDist = 999;
    let policeBusted = false;
    if (!isMp) {
      const pursuitActive = !this.waitingForInput && this.graceTimer <= 0;
      const heatIntervalSec =
        this.settings.selectedMode === 'survival' ? this.settings.survivalDuration / 5 : 30;

      const policeResult = this.police.update(
        dt,
        this.player,
        heatIntervalSec,
        pursuitActive,
        this.skills.isInvisible() || this.soloRespawning,
        (trauma) => this.chaseCam.addTrauma(trauma),
      );
      this.nearestActiveCopDist = policeResult.nearestActiveDist;
      policeNearestDist = policeResult.nearestDist;
      policeBusted = policeResult.busted;
    } else {
      if (this.mpDispatchMsLeft > 0) {
        this.mpDispatchMsLeft = Math.max(0, this.mpDispatchMsLeft - rawDt * 1000);
        this.bus.emit('graceChanged', {
          waitingForInput: false,
          graceSeconds: this.mpDispatchMsLeft / 1000,
        });
      }
      const mpPolice = this.police.syncMultiplayerState(
        dt,
        this.mpCopsSnapshot,
        this.mpHeatLevel,
        this.player.position,
        this.mpBustedProgress,
      );
      this.nearestActiveCopDist = mpPolice.nearestActiveDist;
      policeNearestDist = mpPolice.nearestDist;
    }

    this.skills.update(
      dt,
      this.player,
      this.police,
      this.world,
      this.nearestActiveCopDist,
      (trauma) => this.chaseCam.addTrauma(trauma),
    );

    if (!isMp) {
      this.objectives.update(
        dt,
        this.player,
        this.world,
        !this.soloRespawning && input.interactPressed,
        () => {
          this.skills.reduceCooldownByFraction(0.25);
        },
        this.soloRespawning,
      );
      this.items.update(dt, this.player, this.police, this.world, (trauma) =>
        this.chaseCam.addTrauma(trauma),
      );
    } else {
      if (this.mpRespawning) {
        this.mpRespawnSecLeft = Math.max(0, this.mpRespawnSecLeft - rawDt);
        this.ui.setMpRespawnBanner(true, this.mpRespawnReasonLabel, this.mpRespawnSecLeft);
      }

      this.objectives.updateMultiplayer(
        dt,
        this.player,
        input.interactPressed,
        this.mpRespawning,
        {
          onClaimPickup: (slotId) => this.mp.claimPickup(slotId),
          onCompleteDropoff: () => this.mp.completeDropoff(),
        },
      );
      this.items.updateMultiplayer(
        dt,
        this.player,
        this.police,
        this.world,
        (trauma) => this.chaseCam.addTrauma(trauma),
        this.mpRespawning,
        (crateId) => this.mp.claimCrate(crateId),
      );
      this.remotePlayers.update(dt);
      const localId = this.mp.getPlayerId();
      if (localId) {
        this.player.resolveRivalCollisions(
          this.remotePlayers.getRivalColliders(),
          localId,
          (targetId, closingSpeed, nx, nz) => {
            this.fx.spawnImpactBurst(this.player.position, 12);
            this.sound.playImpact(0.75);
            this.chaseCam.addTrauma(0.32);
            this.mp.sendPvpRam(targetId, closingSpeed, nx, nz);
          },
        );
      }

      if (this.mpPendingScoreDelta > 0 && now - this.lastScoreReportSentMs >= 165) {
        const chunk = Math.min(MP_DRIFT_SCORE_REPORT_MAX, Math.round(this.mpPendingScoreDelta));
        this.mpPendingScoreDelta = Math.max(0, this.mpPendingScoreDelta - chunk);
        if (chunk >= 1) {
          this.lastScoreReportSentMs = now;
          this.mp.reportScoreDelta(chunk);
        }
      }

      if (now - this.lastPoseSentMs >= POSE_BROADCAST_INTERVAL_MS) {
        this.lastPoseSentMs = now;
        const spawnProtected =
          now < this.mpSpawnProtectUntilMs || this.player.spawnProtectTimer > 0;
        this.mp.sendPose({
          t: now,
          x: this.player.position.x,
          y: this.player.position.y,
          z: this.player.position.z,
          yaw: this.player.yaw,
          rollAngle: this.player.rollAngle,
          pitchAngle: this.player.pitchAngle,
          speed: this.player.speed,
          steerVisual: input.steer,
          isDrifting: this.player.isDrifting,
          boostActive:
            this.player.boostTimer > 0 ||
            this.player.rocketTimer > 0 ||
            this.player.accelerateActive ||
            this.player.apexDrifterActive,
          invisible: this.skills.isInvisible(),
          respawning: this.mpRespawning,
          protected: spawnProtected,
          bellSeq: this.bellSeq,
        });
      }
    }

    this.world.update(dt, this.elapsedTime, this.player.position);
    if (
      (this.player.rocketTimer > 0 ||
        this.player.accelerateActive ||
        this.player.apexDrifterActive) &&
      Math.random() < dt * 14
    ) {
      this.fx.spawnBoostBurst(this.player.position, false);
    }
    this.fx.update(dt);

    this.sound.updateContinuous(
      dt,
      Math.abs(this.player.speed),
      driftSlipRatio,
      policeNearestDist,
      !mpOverlayOpen,
    );

    this.chaseCam.update(
      rawDt,
      this.player.position,
      this.player.yaw,
      this.player.speed,
      this.player.isDrifting,
      this.player.boostTimer > 0 ||
        this.player.rocketTimer > 0 ||
        this.player.accelerateActive ||
        this.player.apexDrifterActive,
      input.lookBack,
      this.world,
    );

    // Survival timer & Extraction Zone handling (Solo only)
    let displayClockSec = this.survivalTime;
    let quotaMissed = false;
    if (!isMp && this.settings.selectedMode === 'survival') {
      const remaining = Math.max(0, this.settings.survivalDuration - this.survivalTime);
      displayClockSec = remaining;
      if (remaining <= 0) {
        this.objectives.setSpawningEnabled(false);
        const dist = this.player.position.distanceTo(this.world.extractionPos);
        const requiredFares = requiredFaresForDuration(this.settings.survivalDuration);
        if (this.objectives.isQuotaMet()) {
          if (!this.extractionAnnounced) {
            this.extractionAnnounced = true;
            this.world.setExtractionActive(true);
            this.sound.playJuke();
            this.bus.emit('popup', { text: 'EXTRACT AT GOLDEN PAGODA!', tone: 'heal' });
          }
          this.bus.emit('extractionChanged', {
            active: true,
            distMeters: dist,
            quotaMet: true,
            faresLeft: 0,
          });
        } else if (this.objectives.hasPassenger) {
          const faresLeft = Math.max(1, requiredFares - this.objectives.faresCompleted);
          this.bus.emit('extractionChanged', {
            active: false,
            distMeters: dist,
            quotaMet: false,
            faresLeft,
          });
        } else {
          quotaMissed = true;
        }
      }
    }

    // Project damaged or stunned police health bars to screen space (Solo & MP)
    const copBars: CopHpBarData[] = [];
    for (let i = 0; i < this.police.units.length; i++) {
      const cop = this.police.units[i];
      if (cop.destroyed || (cop.hp >= cop.maxHp && cop.stunTimer <= 0)) continue;
      this.projVec.set(cop.pos.x, cop.pos.y + 2.35, cop.pos.z).project(this.chaseCam.camera);
      if (
        this.projVec.z < 1 &&
        Math.abs(this.projVec.x) <= 1.05 &&
        Math.abs(this.projVec.y) <= 1.05
      ) {
        copBars.push({
          id: i,
          x: (this.projVec.x * 0.5 + 0.5) * window.innerWidth,
          y: (-this.projVec.y * 0.5 + 0.5) * window.innerHeight,
          pct: cop.hp / cop.maxHp,
          stunned: cop.stunTimer > 0,
        });
      }
    }
    this.ui.syncCopHealthBars(copBars);

    if (isMp && !mpOverlayOpen) {
      const plates = this.remotePlayers.getProjectedNameplates(
        this.chaseCam.camera,
        window.innerWidth,
        window.innerHeight,
        this.player.position,
      );
      this.ui.syncRemoteNameplates(plates);
    } else if (mpOverlayOpen) {
      this.ui.syncRemoteNameplates([]);
    }

    const rivals = isMp ? this.remotePlayers.getRadarMarkers() : [];
    const totalRiders = isMp ? this.remotePlayers.getRivalCount() + 1 : 1;
    const activeRadarTargets = this.objectives.getActiveRadarTargets();
    const activeCrates = this.items.getActiveCrateMarkers();
    this.ui.updateLiveWidgets(
      this.player.speed,
      displayClockSec,
      this.player.rollAngle,
      this.player.position.x,
      this.player.position.z,
      this.player.yaw,
      this.objectives.hasPassenger,
      this.world,
      this.police.units,
      activeRadarTargets,
      rivals,
      totalRiders,
      activeCrates,
    );

    this.renderer.render(this.scene, this.chaseCam.camera);

    if (!isMp) {
      if (quotaMissed) {
        this.triggerGameOver('quota_missed');
      } else if (
        this.settings.selectedMode === 'survival' &&
        !this.soloRespawning &&
        this.world.isInsideExtractionZone(this.player.position)
      ) {
        this.triggerGameOver('survived');
      } else if (!this.soloRespawning && (outOfBounds || policeBusted || this.player.health <= 0)) {
        const lostOvertimePassenger =
          this.settings.selectedMode === 'survival' &&
          this.survivalTime >= this.settings.survivalDuration &&
          !this.objectives.isQuotaMet();
        if (lostOvertimePassenger) {
          this.triggerGameOver('quota_missed');
        } else if (this.soloLivesLeft > 1) {
          const label = outOfBounds ? 'CURFEW BREACH' : policeBusted ? 'BUSTED' : 'WRECKED';
          this.beginSoloRespawn(label);
        } else {
          const reason: GameOverReason = outOfBounds ? 'out_of_bounds' : policeBusted ? 'busted' : 'wrecked';
          this.triggerGameOver(reason);
        }
      }
    } else if (!this.mpRespawning && (outOfBounds || this.player.health <= 0)) {
      const reason: WreckReason = outOfBounds ? 'out_of_bounds' : 'wrecked';
      this.mpRespawning = true;
      this.mpRespawnSecLeft = MP_RESPAWN_COOLDOWN_MS / 1000;
      this.mpRespawnReasonLabel = outOfBounds ? 'CURFEW BREACH' : 'WRECKED';
      this.player.setWreckedLocked(true);
      this.skills.cancelActiveOnWreck(this.player);
      this.items.clearMpPendingUse();
      this.objectives.dropMpPassengerOnWreck(this.player);
      this.ui.setMpRespawnBanner(true, this.mpRespawnReasonLabel, this.mpRespawnSecLeft);
      this.fx.spawnImpactBurst(this.player.position, 18);
      this.chaseCam.addTrauma(0.55);
      this.bus.emit('popup', {
        text: `${this.mpRespawnReasonLabel}! RESPAWNING IN 3s`,
        tone: 'danger',
      });
      this.mp.reportWrecked(reason);
    }
  }
}

new SikeKarGame();
