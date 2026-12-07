import * as THREE from 'three';
import {
  EventBus,
  SKILLS_CATALOG,
  SkillHighlight,
  SkillHudState,
  SkillId,
  forwardFromYaw,
} from '../types';
import { SikeKarController } from '../physics/SikeKarController';
import { PoliceManager } from '../entities/PoliceManager';
import { TownWorld } from '../world/TownWorld';
import { EffectsManager } from '../fx/EffectsManager';
import { SoundEngine } from '../audio/SoundEngine';
import type { MpSkillAction } from '../shared/protocol';

interface TraceSample {
  x: number;
  y: number;
  z: number;
  yaw: number;
  moveYaw: number;
  speed: number;
  health: number;
}

export class SkillManager {
  private skillId: SkillId = 'boom';
  private cooldownRemaining = 0;
  private maxCooldown = 18;
  private activeRemaining = 0;
  private maxActive = 0;

  private readonly traceHistory: TraceSample[] = [];
  private traceSampleAccum = 0;
  private tarDropAccum = 0;
  private lastEmitTime = 0;

  private readonly traceAnchorMesh: THREE.Mesh;
  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpPush = new THREE.Vector3();
  private mpSkillHook:
    | ((action: MpSkillAction, x: number, y: number, z: number, yaw: number) => void)
    | null = null;

  constructor(
    scene: THREE.Scene,
    private readonly bus: EventBus,
    private readonly sound: SoundEngine,
    private readonly fx: EffectsManager,
  ) {
    this.traceAnchorMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.35, 24),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
      }),
    );
    this.traceAnchorMesh.rotation.x = -Math.PI / 2;
    this.traceAnchorMesh.position.y = 0.04;
    this.traceAnchorMesh.visible = false;
    scene.add(this.traceAnchorMesh);
  }

  setMultiplayerHook(
    hook: ((action: MpSkillAction, x: number, y: number, z: number, yaw: number) => void) | null,
  ): void {
    this.mpSkillHook = hook;
  }

  reset(skillId: SkillId): void {
    this.skillId = skillId;
    this.cooldownRemaining = 0;
    this.maxCooldown = this.defaultCooldownFor(skillId);
    this.activeRemaining = 0;
    this.maxActive = 0;
    this.traceHistory.length = 0;
    this.traceSampleAccum = 0;
    this.tarDropAccum = 0;
    this.traceAnchorMesh.visible = false;
    this.emitHudState(false);
  }

  private defaultCooldownFor(id: SkillId): number {
    switch (id) {
      case 'boom':
        return 18.0;
      case 'jump':
        return 9.0;
      case 'time_trace':
        return 20.0;
      case 'tar':
        return 18.0;
      case 'invisible':
        return 20.0;
    }
  }

  isInvisible(): boolean {
    return this.skillId === 'invisible' && this.activeRemaining > 0;
  }

  cancelActiveOnWreck(player: SikeKarController): void {
    if (this.skillId === 'tar' && this.activeRemaining > 0) {
      this.finishTarActive();
      this.mpSkillHook?.('tar_stop', player.position.x, player.position.y, player.position.z, player.yaw);
    } else if (this.skillId === 'invisible' && this.activeRemaining > 0) {
      player.mesh.setStealthVisual(false);
    }
    this.activeRemaining = 0;
    this.maxActive = 0;
    this.tarDropAccum = 0;
    this.traceHistory.length = 0;
    this.traceSampleAccum = 0;
    this.traceAnchorMesh.visible = false;
    this.emitHudState(false);
  }

  reduceCooldownByFraction(fraction = 0.4): void {
    if (this.cooldownRemaining <= 0) return;
    const reduction = this.maxCooldown * fraction;
    this.cooldownRemaining = Math.max(0, this.cooldownRemaining - reduction);
    if (this.cooldownRemaining === 0) {
      this.sound.playPickup();
    }
  }

  tryActivate(
    player: SikeKarController,
    police: PoliceManager,
    world: TownWorld,
    nearestCopDist: number,
    onCameraTrauma: (amount: number) => void,
  ): void {
    const isBeingRammed = nearestCopDist < 6.0 || player.timeSincePoliceHit < 1.2;

    // Tar toggle deactivation while active
    if (this.skillId === 'tar' && this.activeRemaining > 0) {
      this.finishTarActive();
      this.mpSkillHook?.('tar_stop', player.position.x, player.position.y, player.position.z, player.yaw);
      this.bus.emit('popup', { text: 'TAR STOPPED — SHORT COOLDOWN', tone: 'gold' });
      this.emitHudState(isBeingRammed);
      return;
    }

    if (this.cooldownRemaining > 0 || this.activeRemaining > 0) return;

    switch (this.skillId) {
      case 'boom': {
        this.maxCooldown = 18.0;
        this.cooldownRemaining = 18.0;
        this.maxActive = 2.0;
        this.activeRemaining = 2.0;

        player.boostTimer = 2.0;
        player.boostPower = 13.5;
        player.speed = Math.max(player.speed, 31.0);
        player.invulnTimer = Math.max(player.invulnTimer, 2.0);

        this.sound.playExplosionBoom();
        this.fx.spawnBoostBurst(player.position, true);
        onCameraTrauma(0.45);
        if (this.mpSkillHook) {
          this.mpSkillHook('boom', player.position.x, player.position.y, player.position.z, player.yaw);
        } else {
          this.blastNearbyCops(player, police, onCameraTrauma);
        }
        this.bus.emit('popup', {
          text: isBeingRammed ? 'BOOM SHOCKWAVE!' : 'BOOM BOOST!',
          tone: 'gold',
        });
        break;
      }

      case 'jump': {
        this.maxActive = 0;
        this.activeRemaining = 0;
        player.launchJump(12.2, 12.5);
        this.sound.playJump();
        this.fx.spawnBoostBurst(player.position, false);
        this.mpSkillHook?.('jump', player.position.x, player.position.y, player.position.z, player.yaw);

        if (isBeingRammed) {
          police.bustedProgress = 0;
          this.bus.emit('bustedChanged', { progress: 0 });
          this.maxCooldown = 18.0;
          this.cooldownRemaining = 18.0;
          this.bus.emit('popup', { text: 'ESCAPE JUMP! (2× CD)', tone: 'danger' });
        } else {
          this.maxCooldown = 9.0;
          this.cooldownRemaining = 9.0;
          this.bus.emit('popup', { text: 'JUMP!', tone: 'gold' });
        }
        break;
      }

      case 'time_trace': {
        if (this.traceHistory.length === 0) return;
        const target = this.traceHistory[0];
        this.fx.spawnImpactBurst(player.position, 14);

        player.position.set(target.x, target.y, target.z);
        player.verticalVel = 0;
        player.isAirborne = false;
        player.yaw = target.yaw;
        player.moveYaw = target.moveYaw;
        player.speed = target.speed;
        player.health = target.health;
        player.invulnTimer = 0.9;
        player.syncTransform();
        this.bus.emit('healthChanged', { health: player.health, maxHealth: player.maxHealth });

        police.bustedProgress = 0;
        this.bus.emit('bustedChanged', { progress: 0 });
        this.mpSkillHook?.('time_trace', player.position.x, player.position.y, player.position.z, player.yaw);

        this.traceHistory.length = 0;
        this.traceAnchorMesh.visible = false;
        this.maxCooldown = 20.0;
        this.cooldownRemaining = 20.0;
        this.sound.playTimeWarp();
        this.fx.spawnBoostBurst(player.position, false);
        onCameraTrauma(0.28);
        this.bus.emit('popup', { text: 'TIME TRACE! REWOUND 3S', tone: 'heal' });
        break;
      }

      case 'tar': {
        this.maxActive = 10.0;
        this.activeRemaining = 10.0;
        this.tarDropAccum = 0;
        // Drop first puddle right behind rear wheel immediately
        forwardFromYaw(player.yaw, this.tmpFwd);
        const dropX = player.position.x - this.tmpFwd.x * 2.2;
        const dropZ = player.position.z - this.tmpFwd.z * 2.2;
        world.spawnTarPuddle(dropX, dropZ, 0.65);
        this.mpSkillHook?.('tar_start', player.position.x, player.position.y, player.position.z, player.yaw);
        this.mpSkillHook?.('tar_drop', dropX, player.position.y, dropZ, player.yaw);
        this.sound.playImpact(0.35);
        this.bus.emit('popup', { text: 'SPILLING TAR! PRESS AGAIN TO STOP', tone: 'gold' });
        break;
      }

      case 'invisible': {
        this.maxCooldown = 20.0;
        this.cooldownRemaining = 20.0;
        this.maxActive = 5.5;
        this.activeRemaining = 5.5;
        player.mesh.setStealthVisual(true);
        police.bustedProgress = 0;
        this.bus.emit('bustedChanged', { progress: 0 });
        this.mpSkillHook?.('invisible', player.position.x, player.position.y, player.position.z, player.yaw);
        this.sound.playStealth();
        this.bus.emit('popup', { text: 'INVISIBLE! POLICE LOST SIGHT', tone: 'heal' });
        break;
      }
    }

    this.emitHudState(isBeingRammed);
  }

  private finishTarActive(): void {
    const usedFraction =
      this.maxActive > 0 ? THREE.MathUtils.clamp((this.maxActive - this.activeRemaining) / this.maxActive, 0, 1) : 1;
    const scaledCd = 3.5 + usedFraction * 14.5;
    this.activeRemaining = 0;
    this.maxActive = 0;
    this.maxCooldown = scaledCd;
    this.cooldownRemaining = scaledCd;
  }

  private blastNearbyCops(
    player: SikeKarController,
    police: PoliceManager,
    onCameraTrauma: (amount: number) => void,
  ): void {
    for (const cop of police.units) {
      if (cop.destroyed || cop.stunTimer > 2.5) continue;
      if (Math.abs(cop.pos.y - player.position.y) > 2.0) continue;
      const dx = cop.pos.x - player.position.x;
      const dz = cop.pos.z - player.position.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < 6.8 * 6.8 && distSq > 1e-5) {
        const d = Math.sqrt(distSq);
        this.tmpPush.set(dx / d, 0, dz / d);
        cop.pos.x += this.tmpPush.x * 1.4;
        cop.pos.z += this.tmpPush.z * 1.4;
        cop.vel.copy(this.tmpPush).multiplyScalar(25);
        cop.speed = 25;
        cop.yaw = Math.atan2(-this.tmpPush.x, -this.tmpPush.z);
        cop.stunTimer = 3.2;
        police.damageCop(cop, 45, onCameraTrauma);
        this.fx.spawnImpactBurst(cop.pos, 16);
        onCameraTrauma(0.35);
      }
    }
  }

  update(
    dt: number,
    player: SikeKarController,
    police: PoliceManager,
    world: TownWorld,
    nearestCopDist: number,
    onCameraTrauma: (amount: number) => void,
  ): void {
    const isBeingRammed = nearestCopDist < 6.0 || player.timeSincePoliceHit < 1.2;

    // 1. Active skill behaviors
    if (this.activeRemaining > 0) {
      this.activeRemaining = Math.max(0, this.activeRemaining - dt);

      if (this.skillId === 'boom') {
        if (!this.mpSkillHook) {
          this.blastNearbyCops(player, police, onCameraTrauma);
        }
      } else if (this.skillId === 'tar') {
        this.tarDropAccum += dt;
        if (this.tarDropAccum >= 0.22 && Math.abs(player.speed) > 1.5 && player.position.y < 0.5) {
          this.tarDropAccum = 0;
          forwardFromYaw(player.yaw, this.tmpFwd);
          const dropX = player.position.x - this.tmpFwd.x * 2.2;
          const dropZ = player.position.z - this.tmpFwd.z * 2.2;
          world.spawnTarPuddle(dropX, dropZ, 0.65);
          this.mpSkillHook?.('tar_drop', dropX, player.position.y, dropZ, player.yaw);
        }
        if (this.activeRemaining === 0) {
          this.finishTarActive();
          this.mpSkillHook?.('tar_stop', player.position.x, player.position.y, player.position.z, player.yaw);
          this.bus.emit('popup', { text: 'TAR DEPLETED', tone: 'gold' });
        }
      } else if (this.skillId === 'invisible' && this.activeRemaining === 0) {
        player.mesh.setStealthVisual(false);
        this.bus.emit('popup', { text: 'VISIBLE — COPS ALERTED!', tone: 'danger' });
      }
    }

    // 2. Cooldown tick (Tar waits until active spilling ends before cooling down)
    if (!(this.skillId === 'tar' && this.activeRemaining > 0)) {
      if (this.cooldownRemaining > 0) {
        this.cooldownRemaining = Math.max(0, this.cooldownRemaining - dt);
      }
    }

    // 3. Time Trace 3-second history sampling
    if (this.skillId === 'time_trace' && !player.wreckedLocked) {
      this.traceSampleAccum += dt;
      if (this.traceSampleAccum >= 0.05) {
        this.traceSampleAccum = 0;
        this.traceHistory.push({
          x: player.position.x,
          y: player.position.y,
          z: player.position.z,
          yaw: player.yaw,
          moveYaw: player.moveYaw,
          speed: player.speed,
          health: player.health,
        });
        if (this.traceHistory.length > 60) {
          this.traceHistory.shift();
        }
      }
      if (this.cooldownRemaining <= 0 && this.traceHistory.length > 0) {
        const oldest = this.traceHistory[0];
        this.traceAnchorMesh.position.set(oldest.x, oldest.y + 0.05, oldest.z);
        this.traceAnchorMesh.visible = true;
      } else {
        this.traceAnchorMesh.visible = false;
      }
    } else {
      this.traceAnchorMesh.visible = false;
    }

    // Throttle UI emissions smoothly (~15 Hz) or when state changes
    this.lastEmitTime += dt;
    if (this.lastEmitTime >= 0.066) {
      this.lastEmitTime = 0;
      this.emitHudState(isBeingRammed);
    }
  }

  getHudState(isBeingRammed: boolean): SkillHudState {
    const meta = SKILLS_CATALOG[this.skillId];
    let highlight: SkillHighlight = 'none';
    let badgeText = 'READY [E]';

    if (this.skillId === 'tar' && this.activeRemaining > 0) {
      highlight = 'active_toggle';
      badgeText = `STOP (${this.activeRemaining.toFixed(1)}s)`;
    } else if (this.activeRemaining > 0) {
      badgeText = `${this.activeRemaining.toFixed(1)}s`;
    } else if (this.cooldownRemaining > 0) {
      badgeText = `${Math.ceil(this.cooldownRemaining)}s`;
    } else if (isBeingRammed && this.skillId === 'boom') {
      highlight = 'rammed_boost';
      badgeText = 'SHOCKWAVE!';
    } else if (isBeingRammed && this.skillId === 'jump') {
      highlight = 'rammed_penalty';
      badgeText = 'ESCAPE · 2× CD!';
    }

    return {
      skillId: this.skillId,
      icon: meta.icon,
      name: meta.name,
      cooldownRemaining: this.cooldownRemaining,
      maxCooldown: this.maxCooldown,
      activeRemaining: this.activeRemaining,
      maxActive: this.maxActive,
      highlight,
      badgeText,
    };
  }

  private emitHudState(isBeingRammed: boolean): void {
    this.bus.emit('skillChanged', this.getHudState(isBeingRammed));
  }
}
