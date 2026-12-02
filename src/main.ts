import * as THREE from 'three';
import './style.css';
import {
  EventBus,
  GameMode,
  GameOverReason,
  GameSettings,
  GameState,
  InputState,
  MobileControlScheme,
  PlatformMode,
  SKILLS_CATALOG,
  SkillId,
  SurvivalDurationSec,
} from './types';
import { SoundEngine } from './audio/SoundEngine';
import { SikeKarMesh } from './entities/SikeKarMesh';
import { TownWorld } from './world/TownWorld';
import { SikeKarController } from './physics/SikeKarController';
import { EffectsManager } from './fx/EffectsManager';
import { ChaseCamera } from './camera/ChaseCamera';
import { PoliceManager } from './entities/PoliceManager';
import { SkillManager } from './skills/SkillManager';
import { UIManager } from './ui/UIManager';

const SETTINGS_STORAGE_KEY = 'sike_kar_settings_v2';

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
    selectedMode: 'infinite',
    survivalDuration: 180,
    selectedSkill: 'boom',
  };
  try {
    const raw =
      window.localStorage.getItem(SETTINGS_STORAGE_KEY) ??
      window.localStorage.getItem('sike_kar_settings_v1');
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    const validSkill = parsed.selectedSkill && parsed.selectedSkill in SKILLS_CATALOG;
    const validDur =
      parsed.survivalDuration === 180 ||
      parsed.survivalDuration === 300 ||
      parsed.survivalDuration === 600;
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
        parsed.selectedMode === 'infinite' || parsed.selectedMode === 'survival'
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
  private readonly ui: UIManager;

  private state: GameState = 'landing';
  private settings: GameSettings = loadSavedSettings();

  private score = 0;
  private survivalTime = 0;
  private survivalScoreAccum = 0;
  private peakHeat = 1;
  private nearestActiveCopDist = Infinity;
  private extractionAnnounced = false;

  private readonly keys = new Set<string>();
  private bellQueued = false;
  private skillQueued = false;
  private prevGamepadPause = false;
  private prevGamepadBell = false;
  private prevGamepadSkill = false;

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
    this.scene.fog = new THREE.FogExp2(0xebb076, 0.0046);

    this.setupLighting();

    this.chaseCam = new ChaseCamera(window.innerWidth / window.innerHeight);
    this.world = new TownWorld(this.scene);

    this.sikeKarMesh = new SikeKarMesh();
    this.scene.add(this.sikeKarMesh.root);

    this.fx = new EffectsManager(this.scene);
    this.player = new SikeKarController(this.sikeKarMesh, this.bus, this.sound);
    this.police = new PoliceManager(this.scene, this.world, this.bus, this.fx, this.sound);
    this.skills = new SkillManager(this.scene, this.bus, this.sound, this.fx);

    this.ui = new UIManager(uiRootEl, this.bus, {
      onOpenSetup: () => this.openScreen('setup'),
      onOpenSkills: () => this.openScreen('skills'),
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

    this.bindInputListeners();
    this.bus.emit('settingsChanged', this.settings);
    this.ui.setGameState('landing');

    window.__SIKE_KAR_DEBUG__ = () => ({
      state: this.state,
      fps: Math.round(this.fps),
      mode: this.settings.selectedMode,
      survivalDuration: this.settings.survivalDuration,
      survivalTime: Number(this.survivalTime.toFixed(2)),
      extractionActive: this.world.isExtractionActive(),
      score: Math.floor(this.score),
      heat: this.police.heatLevel,
      copsJuked: this.police.copsJuked,
      activeCops: this.police.units.length,
      bustedProgress: Number(this.police.bustedProgress.toFixed(1)),
      tarPuddles: this.world.tarPuddles.length,
      skill: this.skills.getHudState(
        this.nearestActiveCopDist < 6.0 || this.player.timeSincePoliceHit < 1.2,
      ),
      settings: { ...this.settings },
      touchInput: this.ui.getTouchInput(),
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
      } else if ((code === 'KeyE' || code === 'KeyQ') && this.state === 'playing') {
        this.skillQueued = true;
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
    });
  }

  private openScreen(screen: 'setup' | 'skills' | 'settings'): void {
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
    this.extractionAnnounced = false;
    this.skillQueued = false;
    this.bellQueued = false;

    this.fx.reset();
    this.world.resetDynamicState();
    this.player.reset();
    this.police.reset();
    this.skills.reset(this.settings.selectedSkill);
    this.chaseCam.reset(this.player.position, this.player.yaw);
    this.ui.resetScoreDisplay();

    this.state = 'playing';
    this.ui.setGameState('playing');
    const startText =
      this.settings.selectedMode === 'survival'
        ? `SURVIVE ${this.settings.survivalDuration / 60} MIN!`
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

      const gpPause = Boolean(gp.buttons[9]?.pressed);
      if (gpPause && !this.prevGamepadPause) {
        if (this.state === 'playing') this.pauseGame();
        else if (this.state === 'paused') this.resumeGame();
      }
      this.prevGamepadPause = gpPause;
    }

    return { throttle, brake, steer, drift, lookBack, bellPressed, skillPressed };
  }

  private loop(now: number): void {
    requestAnimationFrame((t) => this.loop(t));

    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTimestamp) / 1000));
    this.lastTimestamp = now;
    this.fps = THREE.MathUtils.lerp(this.fps, 1 / rawDt, 0.1);

    if (
      this.state === 'landing' ||
      this.state === 'setup' ||
      this.state === 'skills' ||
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
    this.survivalTime += rawDt;

    this.survivalScoreAccum += rawDt * 15;
    if (this.survivalScoreAccum >= 1) {
      const whole = Math.floor(this.survivalScoreAccum);
      this.survivalScoreAccum -= whole;
      this.score += whole;
      this.bus.emit('scoreChanged', { score: this.score, delta: 0 });
    }

    const input = this.sampleInput();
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

    const { driftSlipRatio } = this.player.update(dt, input, this.world, {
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
      onLaphetYayCollected: () => {
        this.skills.reduceCooldownByFraction(0.4);
      },
      onSkidPoint: (wheels, intensity) => {
        this.fx.addSkidMarks(wheels, this.player.yaw, intensity);
      },
    });

    const heatIntervalSec =
      this.settings.selectedMode === 'survival' ? this.settings.survivalDuration / 5 : 30;

    const policeResult = this.police.update(
      dt,
      this.player,
      heatIntervalSec,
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
    if (this.settings.selectedMode === 'survival') {
      const remaining = Math.max(0, this.settings.survivalDuration - this.survivalTime);
      displayClockSec = remaining;
      if (remaining <= 0 && !this.extractionAnnounced) {
        this.extractionAnnounced = true;
        this.world.setExtractionActive(true);
        this.sound.playJuke();
        this.bus.emit('popup', { text: 'TIMER DONE! EXTRACT AT PAGODA!', tone: 'heal' });
      }
      if (this.world.isExtractionActive()) {
        const dist = this.player.position.distanceTo(this.world.extractionPos);
        this.bus.emit('extractionChanged', { active: true, distMeters: dist });
      }
    }

    this.ui.updateLiveWidgets(
      this.player.speed,
      displayClockSec,
      this.player.rollAngle,
      this.player.position.x,
      this.player.position.z,
      this.player.yaw,
      this.world,
      this.police.units,
    );

    this.renderer.render(this.scene, this.chaseCam.camera);

    // End conditions
    if (this.settings.selectedMode === 'survival' && this.world.isInsideExtractionZone(this.player.position)) {
      this.triggerGameOver('survived');
    } else if (policeResult.busted) {
      this.triggerGameOver('busted');
    } else if (this.player.health <= 0) {
      this.triggerGameOver('wrecked');
    }
  }
}

new SikeKarGame();
