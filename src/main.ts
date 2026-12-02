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
  SkillId,
  SurvivalDurationSec,
  requiredFaresForDuration,
} from './types';
import { SoundEngine } from './audio/SoundEngine';
import { SikeKarMesh } from './entities/SikeKarMesh';
import { TownWorld } from './world/TownWorld';
import { SikeKarController } from './physics/SikeKarController';
import { EffectsManager } from './fx/EffectsManager';
import { ChaseCamera } from './camera/ChaseCamera';
import { PoliceManager } from './entities/PoliceManager';
import { SkillManager } from './skills/SkillManager';
import { ObjectiveManager } from './gameplay/ObjectiveManager';
import { ItemManager } from './gameplay/ItemManager';
import { CopHpBarData, UIManager } from './ui/UIManager';

const SETTINGS_STORAGE_KEY = 'sike_kar_settings_v3';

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
    platformMode: detectDefaultPlatform(),
    mobileControlScheme: 'joystick',
    selectedMode: 'survival',
    survivalDuration: 60,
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
  private readonly ui: UIManager;

  private state: GameState = 'landing';
  private guideReturnState: 'landing' | 'paused' = 'landing';
  private settings: GameSettings = loadSavedSettings();

  private score = 0;
  private survivalTime = 0;
  private survivalScoreAccum = 0;
  private peakHeat = 1;
  private nearestActiveCopDist = Infinity;
  private waitingForInput = true;
  private graceTimer = 10;
  private dispatchAnnounced = false;
  private extractionAnnounced = false;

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

    this.fx = new EffectsManager(this.scene);
    this.player = new SikeKarController(this.sikeKarMesh, this.bus, this.sound);
    this.police = new PoliceManager(this.scene, this.world, this.bus, this.fx, this.sound);
    this.skills = new SkillManager(this.scene, this.bus, this.sound, this.fx);
    this.objectives = new ObjectiveManager(this.scene, this.bus, this.sound);
    this.items = new ItemManager(this.scene, this.bus, this.fx, this.sound);

    this.ui = new UIManager(uiRootEl, this.bus, {
      onOpenSetup: () => this.openScreen('setup'),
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
      onOpenSettings: () => this.openScreen('settings'),
      onBackToLanding: () => this.goToLanding(),
      onStartGame: () => this.startGame(),
      onResumeGame: () => this.resumeGame(),
      onRestartGame: () => this.startGame(),
      onPauseGame: () => this.pauseGame(),
      onToggleMute: () => this.toggleMute(),
      onToggleReduceShake: () => this.toggleReduceShake(),
      onSetPlatformMode: (mode) => this.setPlatformMode(mode),
      onSetMobileControlScheme: (scheme) => this.setMobileControlScheme(scheme),
      onSetGameMode: (mode) => this.setGameMode(mode),
      onSetSurvivalDuration: (sec) => this.setSurvivalDuration(sec),
      onSetSkill: (skill) => this.setSkill(skill),
      onActivateSkill: () => {
        if (this.state === 'playing') this.skillQueued = true;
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
    });

    this.sound.setMuted(this.settings.muted);
    this.chaseCam.setReduceShake(this.settings.reduceShake);

    this.bus.on('scoreChanged', ({ delta }) => {
      if (delta > 0 && this.state === 'playing') {
        this.score += delta;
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
    this.ui.setGameState('landing');

    window.__SIKE_KAR_DEBUG__ = () => ({
      state: this.state,
      fps: Math.round(this.fps),
      mode: this.settings.selectedMode,
      survivalDuration: this.settings.survivalDuration,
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
        teaGuard: u.isTeaGuard,
        chasing: u.isChasing,
      })),
      bustedProgress: Number(this.police.bustedProgress.toFixed(1)),
      tarPuddles: this.world.tarPuddles.length,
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
        health: Number(this.player.health.toFixed(1)),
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
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.chaseCam.camera.aspect = w / h;
      this.chaseCam.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });

    window.addEventListener('keydown', (e) => {
      this.sound.unlock();
      if (e.repeat) return;

      const code = e.code;
      this.keys.add(code);

      if (code === 'Escape' || code === 'KeyP') {
        if (this.state === 'playing') {
          this.pauseGame();
        } else if (this.state === 'paused') {
          this.resumeGame();
        }
      } else if (code === 'KeyM') {
        this.toggleMute();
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

    window.addEventListener('blur', () => {
      this.keys.clear();
    });
  }

  private openScreen(screen: 'setup' | 'guide' | 'settings'): void {
    this.state = screen;
    this.ui.setGameState(screen);
  }

  private goToLanding(): void {
    this.sound.updateContinuous(0.016, 0, 0, 999, false);
    this.fx.reset();
    this.world.resetDynamicState();
    this.player.reset();
    this.police.reset();
    this.skills.reset(this.settings.selectedSkill);
    this.objectives.reset(0, this.player);
    this.items.reset(this.settings.selectedMode);
    this.ui.syncCopHealthBars([]);
    this.state = 'landing';
    this.ui.setGameState('landing');
  }

  private startGame(): void {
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

    this.fx.reset();
    this.world.resetDynamicState();
    this.player.reset();
    this.police.reset();
    this.skills.reset(this.settings.selectedSkill);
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

  private pauseGame(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.sound.updateContinuous(0.016, 0, 0, 999, false);
    this.ui.setGameState('paused');
  }

  private resumeGame(): void {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.lastTimestamp = performance.now();
    this.ui.setGameState('playing');
  }

  private triggerGameOver(reason: GameOverReason): void {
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

    let drift =
      this.keys.has('Space') ||
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      touch.drift;
    const lookBack = this.keys.has('KeyC') || touch.lookBack;
    let bellPressed = this.bellQueued;
    this.bellQueued = false;
    let skillPressed = this.skillQueued;
    this.skillQueued = false;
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
      itemPressed,
      interactPressed,
    };
  }

  private loop(now: number): void {
    requestAnimationFrame((t) => this.loop(t));

    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTimestamp) / 1000));
    this.lastTimestamp = now;
    this.fps = THREE.MathUtils.lerp(this.fps, 1 / rawDt, 0.1);

    if (
      this.state === 'landing' ||
      this.state === 'setup' ||
      this.state === 'guide' ||
      this.state === 'settings'
    ) {
      this.elapsedTime += rawDt;
      this.world.update(rawDt, this.elapsedTime, this.player.position);
      this.sikeKarMesh.updateVisuals(rawDt, 0, 0, this.player.rollAngle, 0, 0);
      this.chaseCam.updateTitleOrbit(rawDt, this.player.position);
      this.renderer.render(this.scene, this.chaseCam.camera);
      return;
    }

    if (this.state === 'paused' || this.state === 'gameover') {
      this.renderer.render(this.scene, this.chaseCam.camera);
      return;
    }

    const timeScale = this.fx.getTimeScale();
    const dt = rawDt * timeScale;
    this.elapsedTime += dt;

    const input = this.sampleInput();

    if (
      this.waitingForInput &&
      (input.throttle > 0.05 ||
        input.brake > 0.05 ||
        Math.abs(input.steer) > 0.05 ||
        input.drift ||
        input.skillPressed ||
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

    if (input.bellPressed) {
      this.sound.playBell();
      this.sikeKarMesh.triggerBellAnimation();
    }
    if (input.skillPressed) {
      this.skills.tryActivate(
        this.player,
        this.police,
        this.world,
        this.nearestActiveCopDist,
        (trauma) => this.chaseCam.addTrauma(trauma),
      );
    }
    if (input.itemPressed) {
      this.items.tryUseEquippedItem(this.player, this.police, this.world, (trauma) =>
        this.chaseCam.addTrauma(trauma),
      );
    }

    const { driftSlipRatio, outOfBounds } = this.player.update(dt, input, this.world, {
      onImpact: (strength, pos) => {
        this.fx.spawnImpactBurst(pos, 10);
        this.fx.triggerHitStop(55, 0.08);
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
        this.fx.triggerHitStop(tier >= 4 ? 42 : 28, 0.14);
        this.chaseCam.addTrauma(tier >= 4 ? 0.28 : 0.18);
      },
      onLaphetYayCollected: () => {
        this.skills.reduceCooldownByFraction(0.4);
      },
      onSkidPoint: (wheels, intensity) => {
        this.fx.addSkidMarks(wheels, this.player.yaw, intensity);
      },
    });

    const pursuitActive = !this.waitingForInput && this.graceTimer <= 0;
    const heatIntervalSec =
      this.settings.selectedMode === 'survival' ? this.settings.survivalDuration / 5 : 30;

    const policeResult = this.police.update(
      dt,
      this.player,
      heatIntervalSec,
      pursuitActive,
      this.skills.isInvisible(),
      (trauma) => this.chaseCam.addTrauma(trauma),
    );
    this.nearestActiveCopDist = policeResult.nearestActiveDist;

    this.skills.update(
      dt,
      this.player,
      this.police,
      this.world,
      this.nearestActiveCopDist,
      (trauma) => this.chaseCam.addTrauma(trauma),
    );

    this.objectives.update(dt, this.player, this.world, input.interactPressed, () => {
      this.skills.reduceCooldownByFraction(0.25);
    });
    this.items.update(dt, this.player, this.police, this.world, (trauma) =>
      this.chaseCam.addTrauma(trauma),
    );

    this.world.update(dt, this.elapsedTime, this.player.position);
    this.fx.update(dt);

    this.sound.updateContinuous(
      dt,
      Math.abs(this.player.speed),
      driftSlipRatio,
      policeResult.nearestDist,
      true,
    );

    this.chaseCam.update(
      rawDt,
      this.player.position,
      this.player.yaw,
      this.player.speed,
      this.player.isDrifting,
      this.player.boostTimer > 0,
      input.lookBack,
      this.world,
    );

    // Survival timer & Extraction Zone handling
    let displayClockSec = this.survivalTime;
    let quotaMissed = false;
    if (this.settings.selectedMode === 'survival') {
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

    // Project damaged or stunned police health bars to screen space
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
      this.objectives.getActiveTargetPos(),
    );

    this.renderer.render(this.scene, this.chaseCam.camera);

    // End conditions
    if (outOfBounds) {
      this.triggerGameOver('out_of_bounds');
    } else if (quotaMissed) {
      this.triggerGameOver('quota_missed');
    } else if (
      this.settings.selectedMode === 'survival' &&
      this.world.isInsideExtractionZone(this.player.position)
    ) {
      this.triggerGameOver('survived');
    } else if (policeResult.busted) {
      this.triggerGameOver('busted');
    } else if (this.player.health <= 0) {
      this.triggerGameOver('wrecked');
    }
  }
}

new SikeKarGame();
