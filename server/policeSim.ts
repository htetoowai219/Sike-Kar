import {
  HitSourceKind,
  MP_POLICE_CHASE_PERSIST_SEC,
  MP_POLICE_DETECT_RADIUS,
  MP_POLICE_DISPATCH_DELAY_MS,
  MP_PVP_RAM_COOLDOWN_MS,
  MP_PVP_RAM_MIN_CLOSING_SPEED,
  MP_TAR_MAX_PUDDLES,
  MpItemId,
  MpSkillAction,
  MpSkillId,
  PlayerPoseSample,
  PoliceEventKind,
  PoliceUnitSnapshot,
} from '../src/shared/protocol.ts';
import {
  POLICE_STATION_SPAWN,
  ROAD_BLOCKER_DURATION_SEC,
  ROAD_BLOCKER_MAX_ACTIVE,
  RoadBlockerSpanAxis,
  TOWN_POLICE_RADIUS,
  TOWN_SIKE_KAR_RADIUS,
  TownAABB,
  TownRoadNode,
  TownVec3,
  enforceTownFlyoverGuardrails,
  forwardFromYaw2D,
  generateTownColliders,
  generateTownRoadNodes,
  getNextTownRoadWaypoint,
  getTownSurfaceHeight,
  hasTownLineOfSight,
  normalizeTownAngle,
  resolveTownCircleCollision,
  snapWorldPointToRoadBlocker,
} from '../src/shared/townGeometry.ts';

export interface SimPlayerInput {
  id: string;
  skillId: MpSkillId;
  pose: PlayerPoseSample | null;
  respawning: boolean;
  faresDone: number;
}

export interface PoliceSimHitEvent {
  targetId: string;
  attackerId: string | null;
  source: HitSourceKind;
  damage: number;
  impulseX: number;
  impulseZ: number;
  stunSec: number;
  slowSec: number;
  disableSkillSec?: number;
  label: string;
}

export interface PoliceSimEvent {
  kind: PoliceEventKind;
  copId?: number;
  heatLevel: number;
  byPlayerId?: string;
  x?: number;
  z?: number;
}

export interface PoliceSimCallbacks {
  onPlayerHit: (hit: PoliceSimHitEvent) => void;
  onPlayerBusted: (playerId: string) => void;
  onPoliceEvent: (ev: PoliceSimEvent) => void;
  onScoreAward: (playerId: string, delta: number) => void;
  onTarSpawned: (ownerId: string, x: number, z: number) => void;
  onRoadBlockerSpawned: (
    ownerId: string,
    x: number,
    z: number,
    spanAxis: RoadBlockerSpanAxis,
    durationSec: number,
  ) => void;
}

interface ServerPoliceUnit {
  id: number;
  pos: TownVec3;
  vel: TownVec3;
  yaw: number;
  speed: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  respawnTimer: number;
  stunTimer: number;
  stuckTimer: number;
  reverseTimer: number;
  flankSign: number;
  tarExposure: number;
  patrolGoalNodeId: number;
  patrolStallTimer: number;
  isChasing: boolean;
  alertTimer: number;
  targetId: string | null;
  lastDamagedBy: string | null;
}

interface ServerSpike {
  ownerId: string;
  x: number;
  y: number;
  z: number;
  life: number;
}

interface ServerBarrel {
  ownerId: string;
  pos: TownVec3;
  vel: TownVec3;
  vy: number;
  hopCooldown: number;
  radius: number;
  life: number;
}

interface ServerTarPuddle {
  ownerId: string;
  x: number;
  z: number;
  radius: number;
  life: number;
  ownerGraceTimer: number;
}

interface ServerRoadBlocker {
  ownerId: string;
  x: number;
  z: number;
  spanAxis: RoadBlockerSpanAxis;
  life: number;
  aabb: TownAABB;
}

interface PlayerCombatTrack {
  bustedProgress: number;
  copRamCooldownUntil: Map<number, number>;
  lastSkillAt: Map<string, number>;
  tarWindowStartAt: number;
  empSuppressedUntil: number;
  apexDrifterUntil: number;
  roleModelWantedSec: number;
  lastAttackerId: string | null;
  lastAttackedAt: number;
}

const PATROL_ARRIVAL_RADIUS = 12.0;
const PATROL_MIN_GOAL_DIST = 110.0;
const PATROL_STALL_SEC = 4.0;
const TAR_PUDDLE_LIFE_SEC = 14.0;
const TAR_PUDDLE_RADIUS = 2.65;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

export class PoliceRoomSim {
  private readonly colliders: TownAABB[];
  private readonly roadNodes: TownRoadNode[];
  private readonly units: ServerPoliceUnit[] = [];
  private readonly spikes: ServerSpike[] = [];
  private readonly barrels: ServerBarrel[] = [];
  private readonly tarPuddles: ServerTarPuddle[] = [];
  private readonly roadBlockers: ServerRoadBlocker[] = [];
  private readonly roadBlockerAABBs: TownAABB[] = [];
  private readonly playerTracks = new Map<string, PlayerCombatTrack>();
  private readonly pvpRamCooldowns = new Map<string, number>();

  heatLevel = 1;
  dispatched = false;

  constructor() {
    this.colliders = generateTownColliders();
    this.roadNodes = generateTownRoadNodes();
  }

  private getTrack(playerId: string): PlayerCombatTrack {
    let track = this.playerTracks.get(playerId);
    if (!track) {
      track = {
        bustedProgress: 0,
        copRamCooldownUntil: new Map(),
        lastSkillAt: new Map(),
        tarWindowStartAt: 0,
        empSuppressedUntil: 0,
        apexDrifterUntil: 0,
        roleModelWantedSec: 0,
        lastAttackerId: null,
        lastAttackedAt: 0,
      };
      this.playerTracks.set(playerId, track);
    }
    return track;
  }

  getPlayerBustedProgress(playerId: string): number {
    return this.playerTracks.get(playerId)?.bustedProgress ?? 0;
  }

  getPlayerRoleModelWantedSec(playerId: string): number {
    return this.playerTracks.get(playerId)?.roleModelWantedSec ?? 0;
  }

  private isEmpSuppressed(playerId: string, now: number): boolean {
    return now < (this.playerTracks.get(playerId)?.empSuppressedUntil ?? 0);
  }

  private isApexImmune(playerId: string, now: number): boolean {
    const track = this.playerTracks.get(playerId);
    if (!track) return false;
    return now < track.apexDrifterUntil && now >= track.empSuppressedUntil;
  }

  private getRamDamageMultiplier(player: SimPlayerInput, now: number): number {
    if (this.isEmpSuppressed(player.id, now)) return 1.0;
    if (player.skillId === 'brute') return 2.0;
    if (player.skillId === 'godlike_drifter') {
      const track = this.playerTracks.get(player.id);
      if (track && now < track.apexDrifterUntil) return 1.5;
    }
    return 1.0;
  }

  private isAnyActiveCopWithin(x: number, z: number, radius = MP_POLICE_DETECT_RADIUS): boolean {
    const rSq = radius * radius;
    for (const cop of this.units) {
      if (cop.destroyed) continue;
      const dx = cop.pos.x - x;
      const dz = cop.pos.z - z;
      if (dx * dx + dz * dz <= rSq) return true;
    }
    return false;
  }

  private flagRoleModelWantedIfCopNearby(
    playerId: string,
    players: readonly SimPlayerInput[],
    ignoreRadius = false,
  ): void {
    const p = players.find((pl) => pl.id === playerId);
    if (!p || p.skillId !== 'role_model' || !p.pose || p.respawning || p.pose.respawning) return;
    if (ignoreRadius || this.isAnyActiveCopWithin(p.pose.x, p.pose.z, MP_POLICE_DETECT_RADIUS)) {
      this.getTrack(playerId).roleModelWantedSec = MP_POLICE_CHASE_PERSIST_SEC;
    }
  }

  private emitTrackedPlayerHit(
    hit: PoliceSimHitEvent,
    now: number,
    cb: PoliceSimCallbacks,
  ): void {
    if (hit.attackerId && hit.attackerId !== hit.targetId && hit.damage > 0) {
      const targetTrack = this.getTrack(hit.targetId);
      targetTrack.lastAttackerId = hit.attackerId;
      targetTrack.lastAttackedAt = now;
    }
    cb.onPlayerHit(hit);
  }

  recordPlayerWrecked(
    victimId: string,
    players: readonly SimPlayerInput[],
    now: number,
  ): void {
    const track = this.playerTracks.get(victimId);
    if (!track) return;
    if (track.lastAttackerId && now - track.lastAttackedAt <= 4500) {
      this.flagRoleModelWantedIfCopNearby(track.lastAttackerId, players);
    }
    track.lastAttackerId = null;
    track.lastAttackedAt = 0;
  }

  clearPlayerOnRespawnOrLeave(playerId: string): void {
    const track = this.playerTracks.get(playerId);
    if (track) {
      track.bustedProgress = 0;
      track.empSuppressedUntil = 0;
      track.apexDrifterUntil = 0;
      track.roleModelWantedSec = 0;
      track.lastAttackerId = null;
      track.lastAttackedAt = 0;
    }
    for (const cop of this.units) {
      if (cop.targetId === playerId) {
        cop.targetId = null;
        cop.isChasing = false;
        cop.alertTimer = 0;
      }
    }
  }

  removePlayer(playerId: string): void {
    this.clearPlayerOnRespawnOrLeave(playerId);
    this.playerTracks.delete(playerId);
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

  private getClaimedPatrolIds(excludeCop?: ServerPoliceUnit): Set<number> {
    const claimed = new Set<number>();
    for (const u of this.units) {
      if (u !== excludeCop && !u.destroyed) {
        claimed.add(u.patrolGoalNodeId);
      }
    }
    return claimed;
  }

  private pickWholeMapPatrolNode(excludePos: TownVec3, claimedIds: Set<number>): number {
    if (this.roadNodes.length === 0) return 0;
    const minDistSq = PATROL_MIN_GOAL_DIST * PATROL_MIN_GOAL_DIST;
    const distPool: number[] = [];
    const fallbackPool: number[] = [];

    for (const node of this.roadNodes) {
      if (claimedIds.has(node.id)) continue;
      fallbackPool.push(node.id);
      const dx = node.x - excludePos.x;
      const dz = node.z - excludePos.z;
      if (dx * dx + dz * dz >= minDistSq) {
        distPool.push(node.id);
      }
    }

    const pool =
      distPool.length > 0 ? distPool : fallbackPool.length > 0 ? fallbackPool : this.roadNodes.map((n) => n.id);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  private syncHeatCount(): void {
    if (!this.dispatched) return;
    const needed = this.targetPatrolCountForHeat(this.heatLevel);
    for (let k = this.units.length; k < needed; k++) {
      const offsetX = ((k % 3) - 1) * 4.5;
      const offsetZ = Math.floor(k / 3) * 5.5;
      const pos: TownVec3 = {
        x: POLICE_STATION_SPAWN.x + offsetX,
        y: 0,
        z: POLICE_STATION_SPAWN.z + offsetZ,
      };
      this.units.push({
        id: k,
        pos,
        vel: { x: 0, y: 0, z: 0 },
        yaw: Math.PI,
        speed: 0,
        hp: 100,
        maxHp: 100,
        destroyed: false,
        respawnTimer: 0,
        stunTimer: 0,
        stuckTimer: 0,
        reverseTimer: 0,
        flankSign: k % 2 === 0 ? 1 : -1,
        tarExposure: 0,
        patrolGoalNodeId: this.pickWholeMapPatrolNode(pos, this.getClaimedPatrolIds()),
        patrolStallTimer: 0,
        isChasing: false,
        alertTimer: 0,
        targetId: null,
        lastDamagedBy: null,
      });
    }
  }

  private isPlayerEligibleTarget(
    p: SimPlayerInput | undefined,
    copY: number,
    now: number,
  ): boolean {
    if (!p || !p.pose) return false;
    if (p.respawning || p.pose.respawning || p.pose.invisible || p.pose.protected) return false;
    if (Math.abs(p.pose.y - copY) >= 1.6) return false;
    if (p.skillId === 'role_model') {
      const track = this.getTrack(p.id);
      if (now >= track.empSuppressedUntil && track.roleModelWantedSec <= 0) {
        return false;
      }
    }
    return true;
  }

  private redirectCopsFromHiddenTarget(
    hiddenPlayerId: string,
    players: readonly SimPlayerInput[],
    now: number,
  ): void {
    for (const cop of this.units) {
      if (cop.destroyed || cop.targetId !== hiddenPlayerId) continue;

      let bestRival: SimPlayerInput | null = null;
      let bestDistSq = MP_POLICE_DETECT_RADIUS * MP_POLICE_DETECT_RADIUS;
      for (const p of players) {
        if (p.id === hiddenPlayerId || !this.isPlayerEligibleTarget(p, cop.pos.y, now)) continue;
        const dx = p.pose!.x - cop.pos.x;
        const dz = p.pose!.z - cop.pos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq <= bestDistSq) {
          bestDistSq = dSq;
          bestRival = p;
        }
      }

      if (bestRival) {
        cop.targetId = bestRival.id;
        cop.isChasing = true;
        cop.alertTimer = MP_POLICE_CHASE_PERSIST_SEC;
      } else {
        cop.targetId = null;
        cop.isChasing = false;
        cop.alertTimer = 0;
        cop.patrolGoalNodeId = this.pickWholeMapPatrolNode(cop.pos, this.getClaimedPatrolIds(cop));
        cop.patrolStallTimer = 0;
      }
    }
  }

  private isPointInTar(x: number, z: number, playerId: string | null): boolean {
    for (const p of this.tarPuddles) {
      if (playerId !== null && p.ownerId === playerId && p.ownerGraceTimer > 0) continue;
      const dx = x - p.x;
      const dz = z - p.z;
      if (dx * dx + dz * dz <= p.radius * p.radius) return true;
    }
    return false;
  }

  private damageCop(
    cop: ServerPoliceUnit,
    amount: number,
    attackerId: string | null,
    players: readonly SimPlayerInput[],
    now: number,
    cb: PoliceSimCallbacks,
  ): void {
    if (cop.destroyed) return;
    if (attackerId) {
      this.flagRoleModelWantedIfCopNearby(attackerId, players);
      cop.lastDamagedBy = attackerId;
    }
    cop.hp = Math.max(0, cop.hp - amount);
    const attackerInput = attackerId ? players.find((p) => p.id === attackerId) : undefined;
    if (attackerId && !cop.targetId && this.isPlayerEligibleTarget(attackerInput, cop.pos.y, now)) {
      cop.targetId = attackerId;
      cop.isChasing = true;
      cop.alertTimer = MP_POLICE_CHASE_PERSIST_SEC;
    } else if (!attackerId || this.isPlayerEligibleTarget(attackerInput, cop.pos.y, now)) {
      cop.isChasing = true;
      cop.alertTimer = MP_POLICE_CHASE_PERSIST_SEC;
    }

    if (cop.hp <= 0) {
      cop.destroyed = true;
      cop.respawnTimer = 12.0;
      cop.speed = 0;
      cop.isChasing = false;
      cop.alertTimer = 0;
      cop.targetId = null;
      const awardTo = attackerId ?? cop.lastDamagedBy;
      if (awardTo) {
        cb.onScoreAward(awardTo, 400);
      }
      cb.onPoliceEvent({
        kind: 'cop_wrecked',
        copId: cop.id,
        heatLevel: this.heatLevel,
        byPlayerId: awardTo ?? undefined,
        x: cop.pos.x,
        z: cop.pos.z,
      });
    }
  }

  private jukeCop(cop: ServerPoliceUnit, cb: PoliceSimCallbacks): void {
    cop.stunTimer = 3.0;
    const awardTo = cop.targetId ?? cop.lastDamagedBy;
    if (awardTo) {
      cb.onScoreAward(awardTo, 300);
    }
    cb.onPoliceEvent({
      kind: 'cop_juked',
      copId: cop.id,
      heatLevel: this.heatLevel,
      byPlayerId: awardTo ?? undefined,
      x: cop.pos.x,
      z: cop.pos.z,
    });
  }

  spawnItem(
    ownerId: string,
    itemId: MpItemId,
    x: number,
    y: number,
    z: number,
    yaw: number,
    players: readonly SimPlayerInput[],
    now: number,
    cb: PoliceSimCallbacks,
  ): void {
    const fwd = forwardFromYaw2D(yaw);
    switch (itemId) {
      case 'spikes': {
        this.spikes.push({
          ownerId,
          x: x - fwd.x * 1.9,
          y,
          z: z - fwd.z * 1.9,
          life: 20.0,
        });
        break;
      }
      case 'barrel': {
        const speed = 19.5;
        const bx = x - fwd.x * 2.0;
        const bz = z - fwd.z * 2.0;
        const groundY = getTownSurfaceHeight(bx, bz, y);
        this.barrels.push({
          ownerId,
          pos: { x: bx, y: groundY + 0.85, z: bz },
          vel: { x: -fwd.x * speed, y: 0, z: -fwd.z * speed },
          vy: 2.6,
          hopCooldown: 0.28 + Math.random() * 0.3,
          radius: 0.55,
          life: 4.5,
        });
        break;
      }
      case 'jammer': {
        const empRadius = 24;
        for (const cop of this.units) {
          if (cop.destroyed) continue;
          const dx = cop.pos.x - x;
          const dz = cop.pos.z - z;
          if (Math.hypot(dx, dz) < empRadius) {
            cop.stunTimer = Math.max(cop.stunTimer, 4.5);
            cop.speed *= 0.2;
            this.damageCop(cop, 35, ownerId, players, now, cb);
          }
        }
        for (const p of players) {
          if (p.id === ownerId || !p.pose || p.respawning || p.pose.respawning || p.pose.protected) {
            continue;
          }
          if (Math.abs(p.pose.y - y) >= 2.2) continue;
          const d = Math.hypot(p.pose.x - x, p.pose.z - z);
          if (d < empRadius) {
            const targetTrack = this.getTrack(p.id);
            targetTrack.empSuppressedUntil = Math.max(targetTrack.empSuppressedUntil, now + 3000);
            targetTrack.apexDrifterUntil = 0;
            cb.onPlayerHit({
              targetId: p.id,
              attackerId: ownerId,
              source: 'jammer',
              damage: 0,
              impulseX: 0,
              impulseZ: 0,
              stunSec: 0,
              slowSec: 0,
              disableSkillSec: 3.0,
              label: 'ABILITIES DISABLED!',
            });
          }
        }
        break;
      }
      case 'rocket': {
        // Rocket speed & no-brake boost executes client-side while item_use broadcasts launch VFX
        break;
      }
    }
  }

  handleSkillAction(
    playerId: string,
    action: MpSkillAction,
    x: number,
    y: number,
    z: number,
    yaw: number,
    players: readonly SimPlayerInput[],
    now: number,
    cb: PoliceSimCallbacks,
    durationMs?: number,
  ): boolean {
    const actor = players.find((p) => p.id === playerId);
    if (!actor) return false;
    const expectedSkill: MpSkillId =
      action === 'tar_start' || action === 'tar_drop' || action === 'tar_stop'
        ? 'tar'
        : action === 'apex_drifter'
          ? 'godlike_drifter'
          : action;
    if (actor.skillId !== expectedSkill) {
      return false;
    }
    if (action !== 'tar_stop' && this.isEmpSuppressed(playerId, now)) {
      return false;
    }

    const track = this.getTrack(playerId);
    // Client SkillManager enforces skill cooldowns plus Fare (-25%) and Laphet Yay (-40%) reductions;
    // server enforces an anti-spam floor rather than full base cooldowns.
    const minCooldownMs =
      action === 'tar_drop'
        ? 140
        : action === 'tar_stop'
          ? 150
          : action === 'road_blocker'
            ? 450
            : action === 'jump'
              ? 650
              : action === 'boom'
                ? 1600
                : action === 'apex_drifter'
                  ? 400
                  : 2000;

    const lastAt = track.lastSkillAt.get(action) ?? 0;
    if (now - lastAt < minCooldownMs) {
      return false;
    }

    if (action === 'apex_drifter') {
      const durMs = durationMs === 8000 ? 8000 : durationMs === 5000 ? 5000 : 3000;
      track.apexDrifterUntil = Math.max(track.apexDrifterUntil, now + durMs);
      track.lastSkillAt.set(action, now);
      return true;
    }

    if (action === 'road_blocker') {
      const preferredAxis: RoadBlockerSpanAxis = Math.abs(Math.sin(yaw)) > 0.5 ? 'z' : 'x';
      const snapped = snapWorldPointToRoadBlocker(x, z, 20, preferredAxis);
      if (!snapped) return false;
      if (this.roadBlockers.length >= ROAD_BLOCKER_MAX_ACTIVE) {
        this.roadBlockers.shift();
        this.roadBlockerAABBs.shift();
      }
      this.roadBlockers.push({
        ownerId: playerId,
        x: snapped.x,
        z: snapped.z,
        spanAxis: snapped.spanAxis,
        life: ROAD_BLOCKER_DURATION_SEC,
        aabb: snapped.aabb,
      });
      this.roadBlockerAABBs.push(snapped.aabb);
      track.lastSkillAt.set(action, now);
      cb.onRoadBlockerSpawned(
        playerId,
        snapped.x,
        snapped.z,
        snapped.spanAxis,
        ROAD_BLOCKER_DURATION_SEC,
      );
      return true;
    }

    if (action === 'tar_start') {
      track.tarWindowStartAt = now;
    } else if (action === 'tar_stop') {
      track.tarWindowStartAt = 0;
    } else if (action === 'tar_drop') {
      if (track.tarWindowStartAt === 0 || now - track.tarWindowStartAt > 10800) {
        return false;
      }
      if (this.tarPuddles.length >= MP_TAR_MAX_PUDDLES) {
        this.tarPuddles.shift();
      }
      this.tarPuddles.push({
        ownerId: playerId,
        x,
        z,
        radius: TAR_PUDDLE_RADIUS,
        life: TAR_PUDDLE_LIFE_SEC,
        ownerGraceTimer: 0.65,
      });
      cb.onTarSpawned(playerId, x, z);
    }

    track.lastSkillAt.set(action, now);

    if (action === 'time_trace' || action === 'jump') {
      track.bustedProgress = 0;
    } else if (action === 'invisible') {
      track.bustedProgress = 0;
      this.redirectCopsFromHiddenTarget(playerId, players, now);
    } else if (action === 'boom') {
      const blastRadius = 6.8;
      for (const cop of this.units) {
        if (cop.destroyed) continue;
        const dx = cop.pos.x - x;
        const dz = cop.pos.z - z;
        const dist = Math.hypot(dx, dz);
        if (dist < blastRadius && Math.abs(cop.pos.y - y) < 2.2) {
          const inv = 1 / Math.max(0.5, dist);
          cop.vel.x += dx * inv * 25;
          cop.vel.z += dz * inv * 25;
          cop.speed = 6;
          cop.stunTimer = Math.max(cop.stunTimer, 3.2);
          this.damageCop(cop, 45, playerId, players, now, cb);
        }
      }
      for (const p of players) {
        if (
          p.id === playerId ||
          !p.pose ||
          p.respawning ||
          p.pose.respawning ||
          p.pose.protected ||
          this.isApexImmune(p.id, now)
        ) {
          continue;
        }
        if (Math.abs(p.pose.y - y) >= 2.2) continue;
        const dx = p.pose.x - x;
        const dz = p.pose.z - z;
        const dist = Math.hypot(dx, dz);
        if (dist < blastRadius) {
          const nx = dist > 0.05 ? dx / dist : 1;
          const nz = dist > 0.05 ? dz / dist : 0;
          this.emitTrackedPlayerHit(
            {
              targetId: p.id,
              attackerId: playerId,
              source: 'boom',
              damage: 25,
              impulseX: nx * 14,
              impulseZ: nz * 14,
              stunSec: 0,
              slowSec: 0,
              label: 'BOOM HIT!',
            },
            now,
            cb,
          );
        }
      }
    }

    return true;
  }

  handlePvpRam(
    attacker: SimPlayerInput,
    target: SimPlayerInput,
    closingSpeed: number,
    nxRaw: number,
    nzRaw: number,
    now: number,
    cb: PoliceSimCallbacks,
  ): boolean {
    if (
      !attacker.pose ||
      !target.pose ||
      attacker.respawning ||
      target.respawning ||
      attacker.pose.respawning ||
      target.pose.respawning ||
      attacker.pose.protected ||
      target.pose.protected
    ) {
      return false;
    }

    if (Math.abs(attacker.pose.y - target.pose.y) >= 1.6) return false;
    // Reject inverted ram attribution if a much slower victim sent the packet due to latency.
    if (Math.abs(attacker.pose.speed) + 2.5 < Math.abs(target.pose.speed)) return false;

    const dx = target.pose.x - attacker.pose.x;
    const dz = target.pose.z - attacker.pose.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 9.0) return false;

    const serverRelClosing = Math.max(
      MP_PVP_RAM_MIN_CLOSING_SPEED,
      Math.abs(attacker.pose.speed) + Math.abs(target.pose.speed) + 6,
    );
    const clampedClosing = clamp(closingSpeed, 0, Math.min(45, serverRelClosing));
    if (clampedClosing < MP_PVP_RAM_MIN_CLOSING_SPEED) return false;

    const pairKey =
      attacker.id < target.id ? `${attacker.id}|${target.id}` : `${target.id}|${attacker.id}`;
    const lastRam = this.pvpRamCooldowns.get(pairKey) ?? 0;
    if (now - lastRam < MP_PVP_RAM_COOLDOWN_MS) return false;
    this.pvpRamCooldowns.set(pairKey, now);

    let nx = nxRaw;
    let nz = nzRaw;
    const nLen = Math.hypot(nx, nz);
    if (nLen > 1e-4) {
      nx /= nLen;
      nz /= nLen;
    } else if (dist > 1e-4) {
      nx = dx / dist;
      nz = dz / dist;
    } else {
      nx = 1;
      nz = 0;
    }

    const baseDmg = clamp(8 + (clampedClosing - 5.5) * 0.8, 8, 22);
    const shove = clamp(clampedClosing * 0.85, 6, 16);

    if (!this.isApexImmune(target.id, now)) {
      const attackerMult = this.getRamDamageMultiplier(attacker, now);
      const dmg = Math.round(baseDmg * attackerMult);
      const hitLabel =
        attackerMult >= 2 ? 'HEAVY RAM!' : attackerMult > 1 ? 'APEX RAM!' : 'RAM HIT!';
      this.emitTrackedPlayerHit(
        {
          targetId: target.id,
          attackerId: attacker.id,
          source: 'ram',
          damage: dmg,
          impulseX: nx * shove,
          impulseZ: nz * shove,
          stunSec: 0,
          slowSec: 0,
          label: hitLabel,
        },
        now,
        cb,
      );
    }

    const targetBruteActive =
      target.skillId === 'brute' && !this.isEmpSuppressed(target.id, now);
    const counterThreshold = targetBruteActive ? 5.0 : 8.0;
    if (Math.abs(target.pose.speed) >= counterThreshold && !this.isApexImmune(attacker.id, now)) {
      const targetMult = this.getRamDamageMultiplier(target, now);
      const counterDmg = Math.round(Math.max(8, baseDmg * 0.7) * targetMult);
      const counterLabel =
        targetMult >= 2
          ? 'HEAVY HEAD-ON!'
          : targetMult > 1
            ? 'APEX HEAD-ON!'
            : 'HEAD-ON RAM!';
      this.emitTrackedPlayerHit(
        {
          targetId: attacker.id,
          attackerId: target.id,
          source: 'ram',
          damage: counterDmg,
          impulseX: -nx * shove * 0.7,
          impulseZ: -nz * shove * 0.7,
          stunSec: 0,
          slowSec: 0,
          label: counterLabel,
        },
        now,
        cb,
      );
    }

    return true;
  }

  step(
    dt: number,
    now: number,
    elapsedMs: number,
    players: readonly SimPlayerInput[],
    cb: PoliceSimCallbacks,
  ): void {
    const totalFares = players.reduce((acc, p) => acc + p.faresDone, 0);
    const desiredHeat = clamp(1 + totalFares, 1, 5);
    const heatChanged = desiredHeat > this.heatLevel;
    if (heatChanged) {
      this.heatLevel = desiredHeat;
    }

    if (!this.dispatched && elapsedMs >= MP_POLICE_DISPATCH_DELAY_MS) {
      this.dispatched = true;
      this.syncHeatCount();
      cb.onPoliceEvent({
        kind: 'dispatched',
        heatLevel: this.heatLevel,
      });
    } else if (this.dispatched && heatChanged) {
      this.syncHeatCount();
      cb.onPoliceEvent({
        kind: 'heat_up',
        heatLevel: this.heatLevel,
      });
    }

    this.stepHazards(dt, now, players, cb);
    if (this.dispatched) {
      this.stepPoliceUnits(dt, now, players, cb);
    }

    // Update Role Model Wanted timer (refreshes while <=42m from an active cop; decays outside)
    for (const p of players) {
      if (p.skillId !== 'role_model') continue;
      const track = this.getTrack(p.id);
      if (track.roleModelWantedSec > 0) {
        if (
          p.pose &&
          !p.respawning &&
          !p.pose.respawning &&
          this.isAnyActiveCopWithin(p.pose.x, p.pose.z, MP_POLICE_DETECT_RADIUS)
        ) {
          track.roleModelWantedSec = MP_POLICE_CHASE_PERSIST_SEC;
        } else {
          track.roleModelWantedSec = Math.max(0, track.roleModelWantedSec - dt);
        }
      }
    }
  }

  private stepHazards(
    dt: number,
    now: number,
    players: readonly SimPlayerInput[],
    cb: PoliceSimCallbacks,
  ): void {
    for (let i = this.roadBlockers.length - 1; i >= 0; i--) {
      const rb = this.roadBlockers[i];
      rb.life -= dt;
      if (rb.life <= 0) {
        this.roadBlockers.splice(i, 1);
        this.roadBlockerAABBs.splice(i, 1);
      }
    }

    for (let i = this.tarPuddles.length - 1; i >= 0; i--) {
      const p = this.tarPuddles[i];
      p.life -= dt;
      if (p.ownerGraceTimer > 0) p.ownerGraceTimer = Math.max(0, p.ownerGraceTimer - dt);
      if (p.life <= 0) {
        this.tarPuddles.splice(i, 1);
      }
    }

    for (let i = this.spikes.length - 1; i >= 0; i--) {
      const s = this.spikes[i];
      s.life -= dt;
      let triggered = false;
      for (const cop of this.units) {
        if (cop.destroyed || Math.abs(cop.pos.y - s.y) >= 1.2) continue;
        if (Math.hypot(cop.pos.x - s.x, cop.pos.z - s.z) < TOWN_POLICE_RADIUS + 1.5) {
          this.damageCop(cop, 100, s.ownerId, players, now, cb);
          triggered = true;
          break;
        }
      }
      if (!triggered) {
        for (const p of players) {
          if (
            p.id === s.ownerId ||
            !p.pose ||
            p.respawning ||
            p.pose.respawning ||
            p.pose.protected
          ) {
            continue;
          }
          if (p.skillId === 'flash' && !this.isEmpSuppressed(p.id, now)) continue;
          if (this.isApexImmune(p.id, now)) continue;
          if (p.pose.y - s.y >= 0.75 || Math.abs(p.pose.y - s.y) >= 1.2) continue;
          if (Math.hypot(p.pose.x - s.x, p.pose.z - s.z) < TOWN_SIKE_KAR_RADIUS + 1.5) {
            this.emitTrackedPlayerHit(
              {
                targetId: p.id,
                attackerId: s.ownerId,
                source: 'spikes',
                damage: 45,
                impulseX: 0,
                impulseZ: 0,
                stunSec: 0,
                slowSec: 1.5,
                label: 'SPIKED!',
              },
              now,
              cb,
            );
            triggered = true;
            break;
          }
        }
      }
      if (triggered || s.life <= 0) {
        this.spikes.splice(i, 1);
      }
    }

    for (let i = this.barrels.length - 1; i >= 0; i--) {
      const b = this.barrels[i];
      b.life -= dt;
      b.pos.x += b.vel.x * dt;
      b.pos.z += b.vel.z * dt;
      resolveTownCircleCollision(this.colliders, b.pos, b.vel, 0.65, this.roadBlockerAABBs);

      const groundY = getTownSurfaceHeight(b.pos.x, b.pos.z, b.pos.y);
      const minCenterY = groundY + b.radius;
      b.vy -= 22 * dt;
      b.pos.y += b.vy * dt;
      if (b.pos.y <= minCenterY) {
        b.pos.y = minCenterY;
        if (b.vy < -2.2) {
          b.vy = -b.vy * 0.42;
        } else {
          b.vy = 0;
          b.hopCooldown -= dt;
          if (b.hopCooldown <= 0) {
            b.vy = 2.4 + Math.random() * 1.8;
            b.hopCooldown = 0.35 + Math.random() * 0.45;
          }
        }
      }

      let hit = false;
      for (const cop of this.units) {
        if (cop.destroyed || Math.abs(cop.pos.y - (b.pos.y - b.radius)) >= 2.2) continue;
        if (Math.hypot(cop.pos.x - b.pos.x, cop.pos.z - b.pos.z) < TOWN_POLICE_RADIUS + 0.95) {
          cop.stunTimer = Math.max(cop.stunTimer, 1.8);
          cop.speed *= 0.25;
          this.damageCop(cop, 60, b.ownerId, players, now, cb);
          hit = true;
          break;
        }
      }
      if (!hit) {
        for (const p of players) {
          if (
            p.id === b.ownerId ||
            !p.pose ||
            p.respawning ||
            p.pose.respawning ||
            p.pose.protected ||
            this.isApexImmune(p.id, now)
          ) {
            continue;
          }
          if (Math.abs(p.pose.y - (b.pos.y - b.radius)) >= 2.0) continue;
          const dx = p.pose.x - b.pos.x;
          const dz = p.pose.z - b.pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < TOWN_SIKE_KAR_RADIUS + 0.95) {
            const nx = dist > 0.05 ? dx / dist : 1;
            const nz = dist > 0.05 ? dz / dist : 0;
            this.emitTrackedPlayerHit(
              {
                targetId: p.id,
                attackerId: b.ownerId,
                source: 'barrel',
                damage: 35,
                impulseX: nx * 12,
                impulseZ: nz * 12,
                stunSec: 0,
                slowSec: 1.0,
                label: 'BARREL HIT!',
              },
              now,
              cb,
            );
            hit = true;
            break;
          }
        }
      }
      if (hit || b.life <= 0) {
        this.barrels.splice(i, 1);
      }
    }
    void now;
  }

  private stepPoliceUnits(
    dt: number,
    now: number,
    players: readonly SimPlayerInput[],
    cb: PoliceSimCallbacks,
  ): void {
    const maxCopSpeed = 20.5 + this.heatLevel * 0.95;
    const catchingPlayers = new Set<string>();

    for (let i = 0; i < this.units.length; i++) {
      const cop = this.units[i];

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
          cop.targetId = null;
          cop.pos.x = POLICE_STATION_SPAWN.x + (Math.random() - 0.5) * 6;
          cop.pos.y = 0;
          cop.pos.z = POLICE_STATION_SPAWN.z;
          cop.yaw = Math.PI;
          cop.patrolGoalNodeId = this.pickWholeMapPatrolNode(cop.pos, this.getClaimedPatrolIds(cop));
          cop.patrolStallTimer = 0;
        }
        continue;
      }

      // Target acquisition + lure/invisibility/Role Model switching
      let currentTarget = cop.targetId
        ? players.find((p) => p.id === cop.targetId)
        : undefined;
      if (currentTarget && !this.isPlayerEligibleTarget(currentTarget, cop.pos.y, now)) {
        currentTarget = undefined;
        cop.targetId = null;
      }

      const distCurrent =
        currentTarget && currentTarget.pose
          ? Math.hypot(currentTarget.pose.x - cop.pos.x, currentTarget.pose.z - cop.pos.z)
          : Infinity;

      let closestVisible: SimPlayerInput | null = null;
      let closestVisibleDist = MP_POLICE_DETECT_RADIUS;
      for (const p of players) {
        if (!this.isPlayerEligibleTarget(p, cop.pos.y, now)) continue;
        const d = Math.hypot(p.pose!.x - cop.pos.x, p.pose!.z - cop.pos.z);
        if (d <= closestVisibleDist) {
          closestVisibleDist = d;
          closestVisible = p;
        }
      }

      if (closestVisible) {
        const shouldSwitch =
          !currentTarget ||
          distCurrent > MP_POLICE_DETECT_RADIUS ||
          (closestVisible.id !== currentTarget.id && closestVisibleDist + 3.0 < distCurrent);
        if (shouldSwitch) {
          cop.targetId = closestVisible.id;
          currentTarget = closestVisible;
        }
        cop.isChasing = true;
        cop.alertTimer = MP_POLICE_CHASE_PERSIST_SEC;
      } else if (cop.isChasing) {
        if (!currentTarget) {
          cop.isChasing = false;
          cop.alertTimer = 0;
          cop.targetId = null;
          cop.patrolGoalNodeId = this.pickWholeMapPatrolNode(cop.pos, this.getClaimedPatrolIds(cop));
          cop.patrolStallTimer = 0;
        } else {
          cop.alertTimer -= dt;
          if (cop.alertTimer <= 0) {
            cop.isChasing = false;
            cop.alertTimer = 0;
            cop.targetId = null;
            cop.patrolGoalNodeId = this.pickWholeMapPatrolNode(cop.pos, this.getClaimedPatrolIds(cop));
            cop.patrolStallTimer = 0;
          }
        }
      }

      if (cop.stunTimer > 0) {
        cop.stunTimer = Math.max(0, cop.stunTimer - dt);
        cop.speed *= Math.max(0, 1 - 4.5 * dt);
        cop.yaw = normalizeTownAngle(cop.yaw + cop.flankSign * 3.5 * dt * (cop.stunTimer / 3.0));
        const fwd = forwardFromYaw2D(cop.yaw);
        cop.vel.x = fwd.x * cop.speed;
        cop.vel.z = fwd.z * cop.speed;
        cop.pos.x += cop.vel.x * dt;
        cop.pos.z += cop.vel.z * dt;
        resolveTownCircleCollision(
          this.colliders,
          cop.pos,
          cop.vel,
          TOWN_POLICE_RADIUS,
          this.roadBlockerAABBs,
        );
        continue;
      }

      const copGroundY = getTownSurfaceHeight(cop.pos.x, cop.pos.z, cop.pos.y);
      cop.pos.y = lerp(cop.pos.y, copGroundY, Math.min(1, dt * 15));

      for (const p of players) {
        if (!this.isPlayerEligibleTarget(p, cop.pos.y, now)) continue;
        const d = Math.hypot(p.pose!.x - cop.pos.x, p.pose!.z - cop.pos.z);
        if (d < 5.5 && (cop.isChasing || d < 15)) {
          catchingPlayers.add(p.id);
        }
      }

      let tarFactor = 1.0;
      if (cop.pos.y < 0.65 && this.isPointInTar(cop.pos.x, cop.pos.z, null)) {
        cop.tarExposure = Math.min(3.0, cop.tarExposure + dt);
        tarFactor = 1 - (0.2 + 0.6 * (cop.tarExposure / 3.0));
      } else {
        cop.tarExposure = Math.max(0, cop.tarExposure - dt * 1.8);
      }

      let targetX = cop.pos.x;
      let targetZ = cop.pos.z;
      const distToTarget =
        currentTarget && currentTarget.pose
          ? Math.hypot(currentTarget.pose.x - cop.pos.x, currentTarget.pose.z - cop.pos.z)
          : Infinity;

      if (!cop.isChasing || !currentTarget || !currentTarget.pose) {
        let goalNode = this.roadNodes[cop.patrolGoalNodeId] ?? this.roadNodes[0];
        const distToGoal = Math.hypot(goalNode.x - cop.pos.x, goalNode.z - cop.pos.z);
        if (cop.speed < 3.5 || cop.reverseTimer > 0) {
          cop.patrolStallTimer += dt;
        } else {
          cop.patrolStallTimer = Math.max(0, cop.patrolStallTimer - dt * 0.5);
        }
        if (distToGoal < PATROL_ARRIVAL_RADIUS || cop.patrolStallTimer >= PATROL_STALL_SEC) {
          cop.patrolGoalNodeId = this.pickWholeMapPatrolNode(cop.pos, this.getClaimedPatrolIds(cop));
          cop.patrolStallTimer = 0;
          goalNode = this.roadNodes[cop.patrolGoalNodeId] ?? goalNode;
        }
        const wp = getNextTownRoadWaypoint(this.roadNodes, cop.pos.x, cop.pos.z, goalNode.x, goalNode.z);
        targetX = wp.x;
        targetZ = wp.z;
      } else {
        const tp = currentTarget.pose;
        const los = hasTownLineOfSight(
          this.colliders,
          cop.pos.x,
          cop.pos.z,
          tp.x,
          tp.z,
          1.2,
          this.roadBlockerAABBs,
        );
        if (los) {
          const lead = Math.min(0.9, distToTarget / 28);
          const tfwd = forwardFromYaw2D(tp.yaw);
          targetX = tp.x + tfwd.x * tp.speed * lead + cop.flankSign * 1.4;
          targetZ = tp.z + tfwd.z * tp.speed * lead;
        } else {
          const wp = getNextTownRoadWaypoint(this.roadNodes, cop.pos.x, cop.pos.z, tp.x, tp.z);
          targetX = wp.x;
          targetZ = wp.z;
        }
      }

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
      const yawErr = normalizeTownAngle(desiredYaw - cop.yaw);

      if (cop.reverseTimer > 0) {
        cop.reverseTimer -= dt;
        cop.speed = lerp(cop.speed, -7.5, dt * 6);
        cop.yaw = normalizeTownAngle(cop.yaw - Math.sign(yawErr || 1) * 2.2 * dt);
      } else {
        const turnRate = 2.65;
        const steer = clamp(yawErr * 2.2, -1, 1);
        cop.yaw = normalizeTownAngle(cop.yaw + steer * turnRate * dt);

        const cornerSpeedFactor = Math.abs(yawErr) > 0.75 ? 0.78 : 1.0;
        const patrolFactor = cop.isChasing ? 1.0 : 0.68;
        const targetSpd = maxCopSpeed * cornerSpeedFactor * tarFactor * patrolFactor;
        cop.speed = lerp(cop.speed, targetSpd, dt * (tarFactor < 1 ? 5.5 : 2.4));

        if (cop.speed < 1.5 && (!cop.isChasing || distToTarget > 5)) {
          cop.stuckTimer += dt;
          if (cop.stuckTimer > 1.35) {
            cop.stuckTimer = 0;
            cop.reverseTimer = 0.85;
          }
        } else {
          cop.stuckTimer = Math.max(0, cop.stuckTimer - dt);
        }
      }

      const fwd = forwardFromYaw2D(cop.yaw);
      cop.vel.x = fwd.x * cop.speed;
      cop.vel.z = fwd.z * cop.speed;
      cop.pos.x += cop.vel.x * dt;
      cop.pos.z += cop.vel.z * dt;

      const col = resolveTownCircleCollision(
        this.colliders,
        cop.pos,
        cop.vel,
        TOWN_POLICE_RADIUS,
        this.roadBlockerAABBs,
      );
      enforceTownFlyoverGuardrails(cop.pos, cop.vel, TOWN_POLICE_RADIUS);
      if (col.collided) {
        cop.speed = Math.hypot(cop.vel.x, cop.vel.z);
        if (col.impactSpeed > 9.0 && cop.isChasing && distToTarget < 34) {
          this.jukeCop(cop, cb);
        }
      }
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
        const minDist = TOWN_POLICE_RADIUS * 2;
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
          if (closing > 10 && (a.isChasing || b.isChasing)) {
            if (a.stunTimer <= 0) this.jukeCop(a, cb);
            if (b.stunTimer <= 0) this.jukeCop(b, cb);
          }
        }
      }
    }

    // Cop-vs-Player ram & busted meter
    const hitDist = TOWN_SIKE_KAR_RADIUS + TOWN_POLICE_RADIUS;
    for (const p of players) {
      const track = this.getTrack(p.id);
      const aliveOnRoad =
        p.pose !== null &&
        !p.respawning &&
        !p.pose.respawning &&
        !p.pose.invisible &&
        !p.pose.protected;
      if (aliveOnRoad && p.pose) {
        for (const cop of this.units) {
          if (cop.destroyed || cop.stunTimer > 0) continue;
          if (Math.abs(p.pose.y - cop.pos.y) >= 1.6) continue;
          const dx = p.pose.x - cop.pos.x;
          const dz = p.pose.z - cop.pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < hitDist && dist > 1e-4) {
            if (p.skillId === 'role_model') {
              track.roleModelWantedSec = MP_POLICE_CHASE_PERSIST_SEC;
              cop.targetId = p.id;
              cop.isChasing = true;
              cop.alertTimer = MP_POLICE_CHASE_PERSIST_SEC;
            }
            if (!this.isApexImmune(p.id, now)) {
              const cdUntil = track.copRamCooldownUntil.get(cop.id) ?? 0;
              if (now >= cdUntil) {
                track.copRamCooldownUntil.set(cop.id, now + 750);
                const nx = dx / dist;
                const nz = dz / dist;
                const pfwd = forwardFromYaw2D(p.pose.yaw);
                const relVx = pfwd.x * p.pose.speed - cop.vel.x;
                const relVz = pfwd.z * p.pose.speed - cop.vel.z;
                const impact = Math.max(0, -(relVx * nx + relVz * nz));
                const dmg = Math.round(clamp(8 + impact * 0.55, 8, 18));
                cop.speed *= 0.45;
                cb.onPlayerHit({
                  targetId: p.id,
                  attackerId: null,
                  source: 'cop',
                  damage: dmg,
                  impulseX: nx * 9.5,
                  impulseZ: nz * 9.5,
                  stunSec: 0,
                  slowSec: 0,
                  label: 'RAMMED!',
                });
              }
            }
          }
        }
      }

      if (
        p.pose &&
        !p.respawning &&
        !p.pose.respawning &&
        !p.pose.invisible &&
        !p.pose.protected &&
        catchingPlayers.has(p.id) &&
        Math.abs(p.pose.speed) < 4.2 &&
        (p.skillId !== 'role_model' ||
          now < track.empSuppressedUntil ||
          track.roleModelWantedSec > 0)
      ) {
        track.bustedProgress = Math.min(100, track.bustedProgress + 38 * dt);
      } else {
        track.bustedProgress = Math.max(0, track.bustedProgress - 48 * dt);
      }

      if (track.bustedProgress >= 100) {
        track.bustedProgress = 0;
        cb.onPlayerBusted(p.id);
      }
    }
  }

  getPoliceSnapshots(): PoliceUnitSnapshot[] {
    return this.units.map((u) => ({
      id: u.id,
      x: Math.round(u.pos.x * 100) / 100,
      y: Math.round(u.pos.y * 100) / 100,
      z: Math.round(u.pos.z * 100) / 100,
      yaw: Math.round(u.yaw * 1000) / 1000,
      speed: Math.round(u.speed * 100) / 100,
      hp: Math.round(u.hp),
      maxHp: u.maxHp,
      destroyed: u.destroyed,
      stunned: u.stunTimer > 0,
      isChasing: u.isChasing,
      targetId: u.targetId,
    }));
  }
}
