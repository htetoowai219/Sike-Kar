import * as THREE from 'three';
import {
  EventBus,
  POLICE_RADIUS,
  SIKE_KAR_RADIUS,
  forwardFromYaw,
  normalizeAngle,
} from '../types';
import { TownWorld } from '../world/TownWorld';
import { SikeKarController } from '../physics/SikeKarController';
import { EffectsManager } from '../fx/EffectsManager';
import { SoundEngine } from '../audio/SoundEngine';
import type { PoliceUnitSnapshot } from '../shared/protocol';

export interface PoliceUnit {
  mesh: THREE.Group;
  wheels: THREE.Mesh[];
  redBeacon: THREE.Mesh;
  blueBeacon: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  speed: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  respawnTimer: number;
  stunTimer: number;
  stuckTimer: number;
  reverseTimer: number;
  smokeAccum: number;
  flankSign: number;
  tarExposure: number;
  crateSlowTimer: number;
  patrolGoalNodeId: number;
  patrolStallTimer: number;
  isChasing: boolean;
  alertTimer: number;
}

const POLICE_DETECT_RADIUS = 42;
const POLICE_CHASE_PERSIST_SEC = 5.0;
const PATROL_ARRIVAL_RADIUS = 12.0;
const PATROL_MIN_GOAL_DIST = 110.0;
const PATROL_STALL_SEC = 4.0;

function createPoliceCarMesh(): {
  mesh: THREE.Group;
  wheels: THREE.Mesh[];
  redBeacon: THREE.Mesh;
  blueBeacon: THREE.Mesh;
} {
  const group = new THREE.Group();

  const navyMat = new THREE.MeshStandardMaterial({ color: 0x162947, roughness: 0.4, metalness: 0.3 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.45 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1f2d3d, roughness: 0.15, metalness: 0.5 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1d, roughness: 0.85 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd0d6de, roughness: 0.25, metalness: 0.85 });

  const lower = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.72, 4.25), navyMat);
  lower.position.y = 0.62;
  lower.castShadow = true;
  lower.receiveShadow = true;
  group.add(lower);

  const doors = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.56, 1.85), whiteMat);
  doors.position.set(0, 0.64, 0.05);
  group.add(doors);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.64, 2.05), whiteMat);
  cabin.position.set(0, 1.26, 0.2);
  cabin.castShadow = true;
  group.add(cabin);

  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.48, 1.82), glassMat);
  glass.position.set(0, 1.26, 0.2);
  group.add(glass);

  const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.36, 0.2), chromeMat);
  bumper.position.set(0, 0.5, -2.18);
  group.add(bumper);

  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff4c2 });
  const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), headMat);
  hlL.position.set(-0.68, 0.68, -2.12);
  const hlR = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), headMat);
  hlR.position.set(0.68, 0.68, -2.12);
  group.add(hlL, hlR);

  const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.1, 0.28), chromeMat);
  barBase.position.set(0, 1.63, 0.15);
  group.add(barBase);

  const redBeacon = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.16, 0.26),
    new THREE.MeshStandardMaterial({
      color: 0xff2b3a,
      emissive: 0xff2b3a,
      emissiveIntensity: 2.0,
    }),
  );
  redBeacon.position.set(-0.3, 1.68, 0.15);
  group.add(redBeacon);

  const blueBeacon = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.16, 0.26),
    new THREE.MeshStandardMaterial({
      color: 0x2b7fff,
      emissive: 0x2b7fff,
      emissiveIntensity: 0.2,
    }),
  );
  blueBeacon.position.set(0.3, 1.68, 0.15);
  group.add(blueBeacon);

  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelCoords: [number, number][] = [
    [-0.98, -1.28],
    [0.98, -1.28],
    [-0.98, 1.28],
    [0.98, 1.28],
  ];
  const wheels: THREE.Mesh[] = [];
  for (const [wx, wz] of wheelCoords) {
    const w = new THREE.Mesh(wheelGeo, tireMat);
    w.position.set(wx, 0.36, wz);
    w.castShadow = true;
    group.add(w);
    wheels.push(w);
  }

  return { mesh: group, wheels, redBeacon, blueBeacon };
}

export class PoliceManager {
  readonly units: PoliceUnit[] = [];
  heatLevel = 1;
  copsJuked = 0;
  copsDestroyed = 0;
  bustedProgress = 0;

  private heatTimer = 0;
  private sirenFlashTimer = 0;
  private pursuitStarted = false;
  private readonly tmpFwd = new THREE.Vector3();
  private readonly mpTargets = new Map<number, { x: number; y: number; z: number; yaw: number; speed: number }>();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: TownWorld,
    private readonly bus: EventBus,
    private readonly fx: EffectsManager,
    private readonly sound: SoundEngine,
  ) {}

  reset(): void {
    for (const u of this.units) {
      this.scene.remove(u.mesh);
    }
    this.units.length = 0;
    this.heatLevel = 1;
    this.heatTimer = 0;
    this.copsJuked = 0;
    this.copsDestroyed = 0;
    this.bustedProgress = 0;
    this.pursuitStarted = false;
    this.mpTargets.clear();
    this.bus.emit('heatChanged', { heat: 1 });
    this.bus.emit('bustedChanged', { progress: 0 });
  }

  onPlayerRespawn(): void {
    this.bustedProgress = 0;
    this.bus.emit('bustedChanged', { progress: 0 });
    const claimed = this.getClaimedPatrolIds();
    for (const u of this.units) {
      if (u.destroyed) continue;
      u.isChasing = false;
      u.alertTimer = 0;
      const goal = this.pickWholeMapPatrolNode(u.pos, claimed);
      u.patrolGoalNodeId = goal;
      claimed.add(goal);
    }
  }

  syncMultiplayerState(
    dt: number,
    snapshots: PoliceUnitSnapshot[],
    heatLevel: number,
    localPlayerPos: THREE.Vector3,
    bustedProgress: number,
  ): { nearestDist: number; nearestActiveDist: number } {
    this.heatLevel = heatLevel;
    this.bustedProgress = bustedProgress;
    this.sirenFlashTimer += dt;
    const redBright = Math.floor(this.sirenFlashTimer * 7) % 2 === 0;

    while (this.units.length < snapshots.length) {
      const k = this.units.length;
      const snap = snapshots[k];
      this.spawnUnit(new THREE.Vector3(snap.x, snap.y, snap.z), k);
    }

    let nearestDist = Infinity;
    let nearestActiveDist = Infinity;

    for (let i = 0; i < snapshots.length; i++) {
      const snap = snapshots[i];
      const cop = this.units[i];
      if (!cop) continue;

      const wasDestroyed = cop.destroyed;
      cop.hp = snap.hp;
      cop.maxHp = snap.maxHp;
      cop.destroyed = snap.destroyed;
      cop.isChasing = snap.isChasing;
      cop.stunTimer = snap.stunned ? 1.0 : 0;
      cop.speed = snap.speed;

      this.mpTargets.set(snap.id, {
        x: snap.x,
        y: snap.y,
        z: snap.z,
        yaw: snap.yaw,
        speed: snap.speed,
      });

      const target = this.mpTargets.get(snap.id)!;
      const jumpDist = Math.hypot(target.x - cop.pos.x, target.z - cop.pos.z);
      if (wasDestroyed && !cop.destroyed) {
        cop.pos.set(target.x, target.y, target.z);
        cop.yaw = target.yaw;
      } else if (jumpDist > 14) {
        cop.pos.set(target.x, target.y, target.z);
        cop.yaw = target.yaw;
      } else {
        const blend = Math.min(1, dt * 15);
        cop.pos.x = THREE.MathUtils.lerp(cop.pos.x, target.x, blend);
        cop.pos.y = THREE.MathUtils.lerp(cop.pos.y, target.y, blend);
        cop.pos.z = THREE.MathUtils.lerp(cop.pos.z, target.z, blend);
        const yawDiff = normalizeAngle(target.yaw - cop.yaw);
        cop.yaw = normalizeAngle(cop.yaw + yawDiff * blend);
      }

      cop.mesh.visible = !cop.destroyed;
      cop.mesh.position.copy(cop.pos);
      cop.mesh.rotation.y = cop.yaw;

      const highIntensity = cop.isChasing ? 2.4 : 0.45;
      const lowIntensity = cop.isChasing ? 0.15 : 0.08;
      (cop.redBeacon.material as THREE.MeshStandardMaterial).emissiveIntensity = redBright
        ? highIntensity
        : lowIntensity;
      (cop.blueBeacon.material as THREE.MeshStandardMaterial).emissiveIntensity = redBright
        ? lowIntensity
        : highIntensity;

      if (!cop.destroyed) {
        for (const w of cop.wheels) {
          w.rotation.x -= (cop.speed / 0.36) * dt;
        }
        if (cop.stunTimer > 0) {
          cop.smokeAccum += dt;
          if (cop.smokeAccum >= 0.08) {
            cop.smokeAccum = 0;
            this.fx.spawnSmoke(cop.pos);
          }
        }
        const dist = cop.pos.distanceTo(localPlayerPos);
        if (cop.isChasing && dist < nearestDist) nearestDist = dist;
        if (Math.abs(localPlayerPos.y - cop.pos.y) < 1.6 && (cop.isChasing || dist < 15) && dist < nearestActiveDist) {
          nearestActiveDist = dist;
        }
      }
    }

    for (let i = snapshots.length; i < this.units.length; i++) {
      this.units[i].mesh.visible = false;
      this.units[i].destroyed = true;
    }

    return { nearestDist, nearestActiveDist };
  }

  private getClaimedPatrolIds(excludeCop?: PoliceUnit): Set<number> {
    const claimed = new Set<number>();
    for (const u of this.units) {
      if (u !== excludeCop && !u.destroyed) {
        claimed.add(u.patrolGoalNodeId);
      }
    }
    return claimed;
  }

  private pickWholeMapPatrolNode(excludePos: THREE.Vector3, claimedIds: Set<number>): number {
    const nodes = this.world.roadNodes;
    if (nodes.length === 0) return 0;

    const minDistSq = PATROL_MIN_GOAL_DIST * PATROL_MIN_GOAL_DIST;
    const distPool: number[] = [];
    const fallbackPool: number[] = [];

    for (const node of nodes) {
      if (claimedIds.has(node.id)) continue;
      fallbackPool.push(node.id);
      const dx = node.x - excludePos.x;
      const dz = node.z - excludePos.z;
      if (dx * dx + dz * dz >= minDistSq) {
        distPool.push(node.id);
      }
    }

    const pool =
      distPool.length > 0 ? distPool : fallbackPool.length > 0 ? fallbackPool : nodes.map((n) => n.id);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  private targetPatrolCountForHeat(heat: number): number {
    switch (heat) {
      case 1:
        return 2;
      case 2:
        return 3;
      case 3:
        return 4;
      case 4:
        return 5;
      default:
        return 7;
    }
  }

  private spawnUnit(pos: THREE.Vector3, idxOffset: number): void {
    const { mesh, wheels, redBeacon, blueBeacon } = createPoliceCarMesh();
    mesh.position.copy(pos);
    this.scene.add(mesh);

    const patrolGoalNodeId = this.pickWholeMapPatrolNode(pos, this.getClaimedPatrolIds());
    this.units.push({
      mesh,
      wheels,
      redBeacon,
      blueBeacon,
      pos: pos.clone(),
      vel: new THREE.Vector3(),
      yaw: Math.PI, // facing South out of Police HQ
      speed: 0,
      hp: 100,
      maxHp: 100,
      destroyed: false,
      respawnTimer: 0,
      stunTimer: 0,
      stuckTimer: 0,
      reverseTimer: 0,
      smokeAccum: 0,
      flankSign: idxOffset % 2 === 0 ? 1 : -1,
      tarExposure: 0,
      crateSlowTimer: 0,
      patrolGoalNodeId,
      patrolStallTimer: 0,
      isChasing: false,
      alertTimer: 0,
    });
  }

  private syncHeatCount(): void {
    if (!this.pursuitStarted) return;
    const needed = this.targetPatrolCountForHeat(this.heatLevel);
    for (let k = this.units.length; k < needed; k++) {
      // Spawn staggered right out of Police Station HQ (0, 0, -140)
      const offsetX = ((k % 3) - 1) * 4.5;
      const offsetZ = Math.floor(k / 3) * 5.5;
      this.spawnUnit(
        new THREE.Vector3(
          this.world.policeStationSpawn.x + offsetX,
          0,
          this.world.policeStationSpawn.z + offsetZ,
        ),
        k,
      );
    }
  }

  damageCop(cop: PoliceUnit, amount: number, onCameraTrauma?: (a: number) => void): boolean {
    if (cop.destroyed) return false;
    cop.hp = Math.max(0, cop.hp - amount);
    cop.isChasing = true;
    cop.alertTimer = POLICE_CHASE_PERSIST_SEC;
    this.bus.emit('floatingText', {
      worldPos: cop.pos.clone().add(new THREE.Vector3(0, 2.0, 0)),
      text: `-${Math.round(amount)}`,
      kind: 'hit_cop',
    });

    if (cop.hp <= 0) {
      cop.destroyed = true;
      cop.mesh.visible = false;
      cop.respawnTimer = 12.0;
      this.copsDestroyed += 1;
      this.copsJuked += 1;
      this.sound.playExplosionBoom();
      this.fx.spawnImpactBurst(cop.pos, 24);
      this.fx.triggerHitStop(75, 0.08);
      onCameraTrauma?.(0.42);
      this.bus.emit('scoreChanged', { score: 0, delta: 400 });
      this.bus.emit('popup', { text: 'COP WRECKED! +400', tone: 'gold' });
      return true;
    }
    return false;
  }

  update(
    dt: number,
    player: SikeKarController,
    heatIntervalSec: number,
    pursuitActive: boolean,
    playerInvisible: boolean,
    onCameraTrauma: (amount: number) => void,
  ): { nearestDist: number; nearestActiveDist: number; busted: boolean } {
    if (pursuitActive && !this.pursuitStarted) {
      this.pursuitStarted = true;
      this.syncHeatCount();
    }

    if (this.pursuitStarted) {
      this.heatTimer += dt;
      if (this.heatTimer >= heatIntervalSec && this.heatLevel < 5) {
        this.heatTimer = 0;
        this.heatLevel += 1;
        this.syncHeatCount();
        this.bus.emit('heatChanged', { heat: this.heatLevel });
        this.bus.emit('popup', { text: `HEAT LEVEL ${this.heatLevel}!`, tone: 'danger' });
      }
    }

    this.sirenFlashTimer += dt;
    const redBright = Math.floor(this.sirenFlashTimer * 7) % 2 === 0;

    let nearestDist = Infinity;
    let nearestActiveDist = Infinity;
    let copCatchingClose = false;

    const maxCopSpeed = 20.5 + this.heatLevel * 0.95;

    for (let i = 0; i < this.units.length; i++) {
      const cop = this.units[i];

      // Destroyed cops respawn at Police Station HQ after cooldown
      if (cop.destroyed) {
        cop.respawnTimer -= dt;
        if (cop.respawnTimer <= 0) {
          cop.destroyed = false;
          cop.hp = cop.maxHp;
          cop.stunTimer = 0;
          cop.tarExposure = 0;
          cop.speed = 0;
          cop.isChasing = false;
          cop.alertTimer = 0;
          cop.pos.set(
            this.world.policeStationSpawn.x + (Math.random() - 0.5) * 6,
            0,
            this.world.policeStationSpawn.z,
          );
          cop.yaw = Math.PI;
          cop.patrolGoalNodeId = this.pickWholeMapPatrolNode(cop.pos, this.getClaimedPatrolIds(cop));
          cop.patrolStallTimer = 0;
          cop.mesh.position.copy(cop.pos);
          cop.mesh.rotation.y = cop.yaw;
          cop.mesh.visible = true;
        }
        continue;
      }

      if (cop.crateSlowTimer > 0) cop.crateSlowTimer = Math.max(0, cop.crateSlowTimer - dt);

      const distToPlayer = cop.pos.distanceTo(player.position);
      const sameElevation = Math.abs(player.position.y - cop.pos.y) < 1.6;

      // Detection circle & 10s out-of-circle chase persistence
      const inDetectCircle = !playerInvisible && sameElevation && distToPlayer <= POLICE_DETECT_RADIUS;
      if (inDetectCircle) {
        cop.isChasing = true;
        cop.alertTimer = POLICE_CHASE_PERSIST_SEC;
      } else if (cop.isChasing) {
        if (playerInvisible) {
          cop.isChasing = false;
          cop.alertTimer = 0;
          cop.patrolGoalNodeId = this.pickWholeMapPatrolNode(cop.pos, this.getClaimedPatrolIds(cop));
          cop.patrolStallTimer = 0;
        } else {
          cop.alertTimer -= dt;
          if (cop.alertTimer <= 0) {
            cop.isChasing = false;
            cop.alertTimer = 0;
            cop.patrolGoalNodeId = this.pickWholeMapPatrolNode(cop.pos, this.getClaimedPatrolIds(cop));
            cop.patrolStallTimer = 0;
          }
        }
      }

      if (cop.isChasing && distToPlayer < nearestDist) nearestDist = distToPlayer;

      const highIntensity = cop.isChasing ? 2.4 : 0.45;
      const lowIntensity = cop.isChasing ? 0.15 : 0.08;
      (cop.redBeacon.material as THREE.MeshStandardMaterial).emissiveIntensity = redBright
        ? highIntensity
        : lowIntensity;
      (cop.blueBeacon.material as THREE.MeshStandardMaterial).emissiveIntensity = redBright
        ? lowIntensity
        : highIntensity;

      // Stunned / Juked cop spins out and emits smoke
      if (cop.stunTimer > 0) {
        cop.stunTimer = Math.max(0, cop.stunTimer - dt);
        cop.speed *= Math.max(0, 1 - 4.5 * dt);
        cop.yaw = normalizeAngle(cop.yaw + cop.flankSign * 3.5 * dt * (cop.stunTimer / 3.0));
        forwardFromYaw(cop.yaw, this.tmpFwd);
        cop.vel.copy(this.tmpFwd).multiplyScalar(cop.speed);
        cop.pos.x += cop.vel.x * dt;
        cop.pos.z += cop.vel.z * dt;
        this.world.resolveCircleCollision(cop.pos, cop.vel, POLICE_RADIUS);

        cop.smokeAccum += dt;
        if (cop.smokeAccum >= 0.08) {
          cop.smokeAccum = 0;
          this.fx.spawnSmoke(cop.pos);
        }
        cop.mesh.position.copy(cop.pos);
        cop.mesh.rotation.y = cop.yaw;
        continue;
      }

      // Surface elevation for cops driving across Flyover
      const copGroundY = this.world.getSurfaceHeight(cop.pos.x, cop.pos.z, cop.pos.y);
      cop.pos.y = THREE.MathUtils.lerp(cop.pos.y, copGroundY, Math.min(1, dt * 15));

      if (sameElevation && (cop.isChasing || distToPlayer < 15) && distToPlayer < nearestActiveDist) {
        nearestActiveDist = distToPlayer;
      }
      if (!playerInvisible && sameElevation && distToPlayer < 5.5) {
        copCatchingClose = true;
      }

      // Tar slowdown on police car (20% up to 80%)
      let tarFactor = 1.0;
      if (cop.pos.y < 0.65 && this.world.isPointInTar(cop.pos.x, cop.pos.z, false)) {
        cop.tarExposure = Math.min(3.0, cop.tarExposure + dt);
        tarFactor = 1 - (0.2 + 0.6 * (cop.tarExposure / 3.0));
      } else {
        cop.tarExposure = Math.max(0, cop.tarExposure - dt * 1.8);
      }

      // Target selection: Patrol units roam map-wide road nodes until chasing the player
      let targetX = player.position.x;
      let targetZ = player.position.z;

      if (!cop.isChasing) {
        let goalNode = this.world.roadNodes[cop.patrolGoalNodeId] ?? this.world.roadNodes[0];
        const distToGoal = Math.hypot(goalNode.x - cop.pos.x, goalNode.z - cop.pos.z);

        if (cop.speed < 3.5 || cop.reverseTimer > 0) {
          cop.patrolStallTimer += dt;
        } else {
          cop.patrolStallTimer = Math.max(0, cop.patrolStallTimer - dt * 0.5);
        }

        if (distToGoal < PATROL_ARRIVAL_RADIUS || cop.patrolStallTimer >= PATROL_STALL_SEC) {
          cop.patrolGoalNodeId = this.pickWholeMapPatrolNode(cop.pos, this.getClaimedPatrolIds(cop));
          cop.patrolStallTimer = 0;
          goalNode = this.world.roadNodes[cop.patrolGoalNodeId] ?? goalNode;
        }

        const wp = this.world.getNextRoadWaypoint(cop.pos.x, cop.pos.z, goalNode.x, goalNode.z);
        targetX = wp.x;
        targetZ = wp.z;
      } else {
        const los = this.world.hasLineOfSight(
          cop.pos.x,
          cop.pos.z,
          player.position.x,
          player.position.z,
          1.2,
        );

        if (los) {
          const lead = Math.min(0.9, distToPlayer / 28);
          targetX += player.velocity.x * lead + cop.flankSign * 1.4;
          targetZ += player.velocity.z * lead;
        } else {
          const wp = this.world.getNextRoadWaypoint(
            cop.pos.x,
            cop.pos.z,
            player.position.x,
            player.position.z,
          );
          targetX = wp.x;
          targetZ = wp.z;
        }
      }

      // Repulsion from nearby cops
      for (let j = 0; j < this.units.length; j++) {
        if (i === j || this.units[j].destroyed) continue;
        const other = this.units[j];
        const dx = cop.pos.x - other.pos.x;
        const dz = cop.pos.z - other.pos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < 64 && dSq > 0.01) {
          const d = Math.sqrt(dSq);
          targetX += (dx / d) * 3.8;
          targetZ += (dz / d) * 3.8;
        }
      }

      const desiredYaw = Math.atan2(-(targetX - cop.pos.x), -(targetZ - cop.pos.z));
      const yawErr = normalizeAngle(desiredYaw - cop.yaw);

      if (cop.reverseTimer > 0) {
        cop.reverseTimer -= dt;
        cop.speed = THREE.MathUtils.lerp(cop.speed, -7.5, dt * 6);
        cop.yaw = normalizeAngle(cop.yaw - Math.sign(yawErr || 1) * 2.2 * dt);
      } else {
        const turnRate = 2.65;
        const steer = THREE.MathUtils.clamp(yawErr * 2.2, -1, 1);
        cop.yaw = normalizeAngle(cop.yaw + steer * turnRate * dt);

        const cornerSpeedFactor = Math.abs(yawErr) > 0.75 ? 0.78 : 1.0;
        const crateFactor = cop.crateSlowTimer > 0 ? 0.55 : 1.0;
        const patrolFactor = cop.isChasing ? 1.0 : 0.68;
        const targetSpd = maxCopSpeed * cornerSpeedFactor * tarFactor * crateFactor * patrolFactor;
        cop.speed = THREE.MathUtils.lerp(cop.speed, targetSpd, dt * (tarFactor < 1 ? 5.5 : 2.4));

        if (cop.speed < 1.5 && (!cop.isChasing || distToPlayer > 5)) {
          cop.stuckTimer += dt;
          if (cop.stuckTimer > 1.35) {
            cop.stuckTimer = 0;
            cop.reverseTimer = 0.85;
          }
        } else {
          cop.stuckTimer = Math.max(0, cop.stuckTimer - dt);
        }
      }

      forwardFromYaw(cop.yaw, this.tmpFwd);
      cop.vel.copy(this.tmpFwd).multiplyScalar(cop.speed);
      cop.pos.x += cop.vel.x * dt;
      cop.pos.z += cop.vel.z * dt;

      const col = this.world.resolveCircleCollision(cop.pos, cop.vel, POLICE_RADIUS);
      this.world.enforceFlyoverGuardrails(cop.pos, cop.vel, POLICE_RADIUS);
      if (col.collided) {
        cop.speed = Math.hypot(cop.vel.x, cop.vel.z);
        if (col.impactSpeed > 9.0 && distToPlayer < 34) {
          this.triggerCopJuke(cop, onCameraTrauma);
        }
      }

      if (cop.pos.y < 1.5) {
        const gateCol = this.world.checkTollGateCollision(cop.pos, cop.vel, 0, POLICE_RADIUS);
        if (gateCol.collided) {
          cop.speed = Math.hypot(cop.vel.x, cop.vel.z) * 0.45;
          if (gateCol.impactSpeed > 8.0 && distToPlayer < 36) {
            this.triggerCopJuke(cop, onCameraTrauma);
          }
        }

        if (
          this.world.checkCrateCollisions(cop.pos, 0, POLICE_RADIUS, (cratePos) => {
            this.fx.spawnImpactBurst(cratePos, 8);
          })
        ) {
          cop.speed *= 0.55;
          cop.crateSlowTimer = 0.7;
        }
      }

      for (const w of cop.wheels) {
        w.rotation.x -= (cop.speed / 0.36) * dt;
      }

      cop.mesh.position.copy(cop.pos);
      cop.mesh.rotation.y = cop.yaw;
    }

    // Cop-vs-Cop collisions
    for (let i = 0; i < this.units.length; i++) {
      const a = this.units[i];
      if (a.destroyed) continue;
      for (let j = i + 1; j < this.units.length; j++) {
        const b = this.units[j];
        if (b.destroyed || Math.abs(a.pos.y - b.pos.y) > 1.6) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const minDist = POLICE_RADIUS * 2;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDist * minDist && dSq > 1e-5) {
          const d = Math.sqrt(dSq);
          const nx = dx / d;
          const nz = dz / d;
          const overlap = (minDist - d) * 0.5;
          a.pos.x -= nx * overlap;
          a.pos.z -= nz * overlap;
          b.pos.x += nx * overlap;
          b.pos.z += nz * overlap;

          const relVx = b.vel.x - a.vel.x;
          const relVz = b.vel.z - a.vel.z;
          const closing = -(relVx * nx + relVz * nz);
          if (closing > 10 && a.pos.distanceTo(player.position) < 34) {
            if (a.stunTimer <= 0) this.triggerCopJuke(a, onCameraTrauma);
            if (b.stunTimer <= 0) this.triggerCopJuke(b, onCameraTrauma);
          }
        }
      }
    }

    // Cop-vs-Player ramming collision
    const hitDist = SIKE_KAR_RADIUS + POLICE_RADIUS;
    if (!playerInvisible) {
      for (const cop of this.units) {
        if (cop.destroyed || cop.stunTimer > 0) continue;
        if (Math.abs(player.position.y - cop.pos.y) >= 1.6) continue;

        const dx = player.position.x - cop.pos.x;
        const dz = player.position.z - cop.pos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < hitDist * hitDist && dSq > 1e-5) {
          const d = Math.sqrt(dSq);
          const nx = dx / d;
          const nz = dz / d;
          const overlap = hitDist - d;
          player.position.x += nx * overlap * 0.7;
          player.position.z += nz * overlap * 0.7;
          cop.pos.x -= nx * overlap * 0.3;
          cop.pos.z -= nz * overlap * 0.3;

          const relVx = player.velocity.x - cop.vel.x;
          const relVz = player.velocity.z - cop.vel.z;
          const impact = Math.max(0, -(relVx * nx + relVz * nz));

          player.speed = Math.max(3, player.speed * 0.6);
          player.velocity.x += nx * 7.5;
          player.velocity.z += nz * 7.5;
          player.timeSincePoliceHit = 0;
          cop.speed *= 0.45;

          const dmg = THREE.MathUtils.clamp(8 + impact * 0.55, 8, 18);
          if (player.applyDamage(dmg)) {
            this.sound.playImpact(0.85);
            this.fx.spawnImpactBurst(player.position, 14);
            this.fx.triggerHitStop(70, 0.08);
            onCameraTrauma(0.55);
            this.bus.emit('popup', { text: 'RAMMED!', tone: 'danger' });
          }
        }
      }
    }

    const prevBusted = this.bustedProgress;
    if (!playerInvisible && copCatchingClose && Math.abs(player.speed) < 4.2) {
      this.bustedProgress = Math.min(100, this.bustedProgress + 38 * dt);
    } else {
      this.bustedProgress = Math.max(0, this.bustedProgress - 48 * dt);
    }
    if (Math.abs(this.bustedProgress - prevBusted) > 0.25 || this.bustedProgress === 0) {
      this.bus.emit('bustedChanged', { progress: this.bustedProgress });
    }

    return { nearestDist, nearestActiveDist, busted: this.bustedProgress >= 100 };
  }

  private triggerCopJuke(cop: PoliceUnit, onCameraTrauma: (amount: number) => void): void {
    cop.stunTimer = 3.0;
    this.copsJuked += 1;
    this.sound.playImpact(0.95);
    this.sound.playJuke();
    this.fx.spawnImpactBurst(cop.pos, 18);
    this.fx.triggerHitStop(65, 0.08);
    onCameraTrauma(0.35);
    this.bus.emit('scoreChanged', { score: 0, delta: 300 });
    this.bus.emit('popup', { text: 'COP JUKED! +300', tone: 'gold' });
  }
}
