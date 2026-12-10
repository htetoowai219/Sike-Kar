import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  ClientMessage,
  DEFAULT_FARE_TARGET,
  FARE_SPOTS,
  FareTarget,
  ITEM_CRATE_SPOTS,
  LobbyPlayerState,
  MAX_ROOM_PLAYERS,
  MIN_START_PLAYERS,
  MP_CRATE_RESPAWN_MS,
  MP_DRIFT_SCORE_REPORT_MAX,
  MP_DROPOFF_BONUS_SCORE,
  MP_ITEMS_MAX_AMMO,
  MP_PICKUP_RESPAWN_MS,
  MP_POLICE_DISPATCH_DELAY_MS,
  MP_RESPAWN_COOLDOWN_MS,
  MP_RESPAWN_POINTS,
  MP_SHARED_PICKUP_COUNT,
  MP_SPAWN_POINTS,
  MP_SPAWN_PROTECTION_MS,
  MatchEndReason,
  MatchStanding,
  MpItemId,
  MpSkillId,
  POSE_BROADCAST_INTERVAL_MS,
  PROTOCOL_WORLD_HALF_SIZE,
  PlayerPoseSample,
  PlayerRaceState,
  PoliceUnitSnapshot,
  ROOM_CODE_LEN,
  RaceStateSnapshot,
  RemotePoseEntry,
  RespawnPoint,
  RoomSnapshot,
  SIKE_KAR_COLORS,
  ServerErrorCode,
  ServerMessage,
  SharedCrateSlot,
  SharedPickupSlot,
  SpawnPoint,
  getColorOption,
  isValidColorId,
  isValidFareTarget,
  isValidMpSkillAction,
  isValidSkillId,
  isValidWreckReason,
  manhattanRouteMeters,
  normalizeRoomCode,
  pickConsistentDropoffIndex,
  rollMpItemId,
  sanitizeDisplayName,
} from '../src/shared/protocol.ts';
import { PoliceRoomSim, PoliceSimCallbacks, SimPlayerInput } from './policeSim.ts';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MATCH_TICK_INTERVAL_MS = 250;
const RACE_PERIODIC_SYNC_MS = 1000;
const CLAIM_PICKUP_TOLERANCE_SQ = 14 * 14;
const COMPLETE_DROPOFF_TOLERANCE_SQ = 15 * 15;
const CLAIM_CRATE_TOLERANCE_SQ = 12 * 12;

interface CarriedFareState {
  slotId: 0 | 1;
  pickupSpotIndex: number;
  dropoffSpotIndex: number;
}

interface MemberRaceData {
  faresDone: number;
  score: number;
  carriedFare: CarriedFareState | null;
  equippedItem: MpItemId | null;
  ammo: number;
  respawningUntil: number;
  protectedUntil: number;
}

interface RoomMember {
  id: string;
  ws: WebSocket;
  state: LobbyPlayerState;
  pose: PlayerPoseSample | null;
  race: MemberRaceData;
}

interface ServerPickupSlot {
  slotId: 0 | 1;
  spotIndex: number;
  active: boolean;
  respawnAt: number;
  claimerX: number | null;
  claimerZ: number | null;
}

interface ServerCrateSlot {
  crateId: number;
  x: number;
  z: number;
  itemId: MpItemId;
  active: boolean;
  respawnAt: number;
}

interface MatchState {
  startedAt: number;
  lastSimStepAt: number;
  pickups: ServerPickupSlot[];
  crates: ServerCrateSlot[];
  policeSim: PoliceRoomSim;
  matchTimer: ReturnType<typeof setInterval> | null;
  lastPeriodicSyncAt: number;
  lastAnyBustedActive: boolean;
  lastAnyRoleModelWanted: boolean;
  lastScoreReportAt: Map<string, number>;
  departedStandings: Omit<MatchStanding, 'rank'>[];
}

interface RoomRecord {
  code: string;
  hostId: string;
  phase: 'lobby' | 'playing';
  fareTarget: FareTarget;
  members: RoomMember[];
  tickTimer: ReturnType<typeof setInterval> | null;
  matchState: MatchState | null;
}

function createInitialMemberRace(): MemberRaceData {
  return {
    faresDone: 0,
    score: 0,
    carriedFare: null,
    equippedItem: null,
    ammo: 0,
    respawningUntil: 0,
    protectedUntil: 0,
  };
}

export class RoomManager {
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly socketMembership = new Map<WebSocket, { roomCode: string; playerId: string }>();

  getRoomCount(): number {
    return this.rooms.size;
  }

  handleMessage(ws: WebSocket, msg: ClientMessage): void {
    switch (msg.type) {
      case 'create_room':
        this.handleCreateRoom(ws, msg);
        break;
      case 'join_room':
        this.handleJoinRoom(ws, msg);
        break;
      case 'update_member':
        this.handleUpdateMember(ws, msg);
        break;
      case 'set_fare_target':
        this.handleSetFareTarget(ws, msg.fareTarget);
        break;
      case 'start_match':
        this.handleStartMatch(ws);
        break;
      case 'pose':
        this.handlePose(ws, msg);
        break;
      case 'claim_pickup':
        this.handleClaimPickup(ws, msg.slotId);
        break;
      case 'complete_dropoff':
        this.handleCompleteDropoff(ws);
        break;
      case 'claim_crate':
        this.handleClaimCrate(ws, msg.crateId);
        break;
      case 'use_item':
        this.handleUseItem(ws, msg);
        break;
      case 'player_wrecked':
        this.handlePlayerWrecked(ws, msg.reason);
        break;
      case 'report_score':
        this.handleReportScore(ws, msg.delta);
        break;
      case 'use_skill':
        this.handleUseSkill(ws, msg);
        break;
      case 'pvp_ram':
        this.handlePvpRam(ws, msg);
        break;
      case 'leave_room':
        this.removeSocket(ws, 'left');
        break;
      default:
        this.sendError(ws, 'BAD_REQUEST', 'Unsupported message type.');
        break;
    }
  }

  handleDisconnect(ws: WebSocket): void {
    this.removeSocket(ws, 'disconnected');
  }

  disposeAll(): void {
    for (const room of this.rooms.values()) {
      this.stopRoomTimers(room);
    }
    this.rooms.clear();
    this.socketMembership.clear();
  }

  private handleCreateRoom(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'create_room' }>,
  ): void {
    this.removeSocket(ws, 'left');

    const code = this.generateUniqueCode();
    const playerId = this.generatePlayerId();
    const colorId = isValidColorId(msg.colorId)
      ? getColorOption(msg.colorId).id
      : SIKE_KAR_COLORS[0].id;
    const skillId: MpSkillId = isValidSkillId(msg.skillId) ? msg.skillId : 'boom';

    const member: RoomMember = {
      id: playerId,
      ws,
      state: {
        id: playerId,
        name: sanitizeDisplayName(msg.name),
        colorId,
        skillId,
        ready: false,
        slotIndex: 0,
      },
      pose: null,
      race: createInitialMemberRace(),
    };

    const room: RoomRecord = {
      code,
      hostId: playerId,
      phase: 'lobby',
      fareTarget: DEFAULT_FARE_TARGET,
      members: [member],
      tickTimer: null,
      matchState: null,
    };

    this.rooms.set(code, room);
    this.socketMembership.set(ws, { roomCode: code, playerId });

    this.send(ws, {
      type: 'room_joined',
      playerId,
      room: this.toSnapshot(room),
    });
  }

  private handleJoinRoom(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'join_room' }>,
  ): void {
    const code = normalizeRoomCode(msg.code);
    if (code.length !== ROOM_CODE_LEN) {
      this.sendError(ws, 'ROOM_NOT_FOUND', 'Enter a valid 4-character room code.');
      return;
    }

    const existingMembership = this.socketMembership.get(ws);
    if (existingMembership?.roomCode === code) {
      const currentRoom = this.rooms.get(code);
      if (currentRoom) {
        this.send(ws, {
          type: 'room_joined',
          playerId: existingMembership.playerId,
          room: this.toSnapshot(currentRoom),
        });
        return;
      }
    }

    const room = this.rooms.get(code);
    if (!room) {
      this.sendError(ws, 'ROOM_NOT_FOUND', `Room "${code}" was not found.`);
      return;
    }
    if (room.phase !== 'lobby') {
      this.sendError(ws, 'MATCH_IN_PROGRESS', `Room "${code}" has already started.`);
      return;
    }
    if (room.members.length >= MAX_ROOM_PLAYERS) {
      this.sendError(ws, 'ROOM_FULL', `Room "${code}" is full (4/4 players).`);
      return;
    }

    this.removeSocket(ws, 'left');

    const slotIndex = this.allocateSlotIndex(room);
    if (slotIndex === null) {
      this.sendError(ws, 'ROOM_FULL', `Room "${code}" is full (4/4 players).`);
      return;
    }

    const playerId = this.generatePlayerId();
    const colorId = this.pickColorForJoiner(room, msg.colorId, slotIndex);
    const skillId: MpSkillId = isValidSkillId(msg.skillId) ? msg.skillId : 'boom';

    const member: RoomMember = {
      id: playerId,
      ws,
      state: {
        id: playerId,
        name: sanitizeDisplayName(msg.name),
        colorId,
        skillId,
        ready: false,
        slotIndex,
      },
      pose: null,
      race: createInitialMemberRace(),
    };

    room.members.push(member);
    this.socketMembership.set(ws, { roomCode: code, playerId });

    const snapshot = this.toSnapshot(room);
    this.send(ws, {
      type: 'room_joined',
      playerId,
      room: snapshot,
    });
    this.broadcastExcept(room, playerId, {
      type: 'room_updated',
      room: snapshot,
    });
  }

  private handleUpdateMember(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'update_member' }>,
  ): void {
    const context = this.getMemberContext(ws);
    if (!context) {
      this.sendError(ws, 'BAD_REQUEST', 'You are not in a room.');
      return;
    }
    const { room, member } = context;
    if (room.phase !== 'lobby') {
      this.sendError(ws, 'MATCH_IN_PROGRESS', 'Lobby customization is locked during a match.');
      return;
    }

    let changed = false;
    if (msg.name !== undefined) {
      member.state.name = sanitizeDisplayName(msg.name);
      changed = true;
    }
    if (msg.colorId !== undefined) {
      if (!isValidColorId(msg.colorId)) {
        this.sendError(ws, 'BAD_REQUEST', 'Invalid Sike-Kar color choice.');
        return;
      }
      member.state.colorId = msg.colorId;
      changed = true;
    }
    if (msg.skillId !== undefined) {
      if (!isValidSkillId(msg.skillId)) {
        this.sendError(ws, 'BAD_REQUEST', 'Invalid skill selection.');
        return;
      }
      member.state.skillId = msg.skillId;
      changed = true;
    }
    if (msg.ready !== undefined) {
      if (typeof msg.ready !== 'boolean') {
        this.sendError(ws, 'BAD_REQUEST', 'Invalid ready flag.');
        return;
      }
      member.state.ready = msg.ready;
      changed = true;
    }

    if (changed) {
      this.broadcast(room, {
        type: 'room_updated',
        room: this.toSnapshot(room),
      });
    }
  }

  private handleSetFareTarget(ws: WebSocket, fareTarget: unknown): void {
    const context = this.getMemberContext(ws);
    if (!context) {
      this.sendError(ws, 'BAD_REQUEST', 'You are not in a room.');
      return;
    }
    const { room, member } = context;
    if (member.id !== room.hostId) {
      this.sendError(ws, 'NOT_HOST', 'Only the host can change the fare target.');
      return;
    }
    if (room.phase !== 'lobby') {
      this.sendError(ws, 'MATCH_IN_PROGRESS', 'Cannot change fare target after match start.');
      return;
    }
    if (!isValidFareTarget(fareTarget)) {
      this.sendError(ws, 'BAD_REQUEST', 'Fare target must be 3, 5, 7, or 10.');
      return;
    }

    room.fareTarget = fareTarget;
    this.broadcast(room, {
      type: 'room_updated',
      room: this.toSnapshot(room),
    });
  }

  private handleStartMatch(ws: WebSocket): void {
    const context = this.getMemberContext(ws);
    if (!context) {
      this.sendError(ws, 'BAD_REQUEST', 'You are not in a room.');
      return;
    }
    const { room, member } = context;
    if (member.id !== room.hostId) {
      this.sendError(ws, 'NOT_HOST', 'Only the host can start the match.');
      return;
    }
    if (room.phase !== 'lobby') {
      this.sendError(ws, 'MATCH_IN_PROGRESS', 'Match already started.');
      return;
    }
    if (room.members.length < MIN_START_PLAYERS) {
      this.sendError(ws, 'NOT_READY', 'At least 2 players are required to start.');
      return;
    }
    const allGuestsReady = room.members.every((m) => m.id === room.hostId || m.state.ready);
    if (!allGuestsReady) {
      this.sendError(ws, 'NOT_READY', 'All non-host riders must mark Ready before starting.');
      return;
    }

    room.phase = 'playing';
    const now = Date.now();
    const spawns: Record<string, SpawnPoint> = {};

    for (const m of room.members) {
      const spawn = MP_SPAWN_POINTS[m.state.slotIndex];
      spawns[m.id] = spawn;
      m.race = createInitialMemberRace();
      m.pose = {
        t: now,
        x: spawn.x,
        y: spawn.y,
        z: spawn.z,
        yaw: spawn.yaw,
        rollAngle: 0,
        pitchAngle: 0,
        speed: 0,
        steerVisual: 0,
        isDrifting: false,
        boostActive: false,
        invisible: false,
        respawning: false,
        protected: false,
        bellSeq: 0,
      };
    }

    this.stopRoomTimers(room);
    const matchState = this.createInitialMatchState(now);
    room.matchState = matchState;

    room.tickTimer = setInterval(() => {
      this.broadcastWorldState(room);
    }, POSE_BROADCAST_INTERVAL_MS);

    matchState.matchTimer = setInterval(() => {
      this.tickMatchState(room);
    }, MATCH_TICK_INTERVAL_MS);

    this.broadcast(room, {
      type: 'match_started',
      room: this.toSnapshot(room),
      spawns,
      raceState: this.toRaceStateSnapshot(room, now),
    });
  }

  private handlePose(ws: WebSocket, msg: Extract<ClientMessage, { type: 'pose' }>): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing') return;

    const sanitized = this.validatePose(msg);
    if (!sanitized) return;
    const now = Date.now();
    if (member.race.respawningUntil > now) {
      if (member.pose) {
        member.pose.t = now;
        member.pose.respawning = true;
        member.pose.speed = 0;
        member.pose.protected = false;
        member.pose.invisible = false;
      } else {
        sanitized.respawning = true;
        sanitized.speed = 0;
        sanitized.protected = false;
        sanitized.invisible = false;
        member.pose = sanitized;
      }
      return;
    }
    if (now < member.race.protectedUntil) {
      if (sanitized.respawning) return;
      sanitized.protected = true;
    } else {
      sanitized.protected = false;
    }
    member.pose = sanitized;
  }

  private handleClaimPickup(ws: WebSocket, slotIdRaw: unknown): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;
    if (slotIdRaw !== 0 && slotIdRaw !== 1) return;

    const now = Date.now();
    if (member.race.respawningUntil > now || member.race.carriedFare || !member.pose) return;

    const slot = room.matchState.pickups[slotIdRaw];
    if (!slot || !slot.active) return;

    const spot = FARE_SPOTS[slot.spotIndex];
    if (!spot) return;

    const dx = member.pose.x - spot.x;
    const dz = member.pose.z - spot.z;
    if (dx * dx + dz * dz > CLAIM_PICKUP_TOLERANCE_SQ) return;

    slot.active = false;
    slot.respawnAt = now + MP_PICKUP_RESPAWN_MS;
    slot.claimerX = member.pose.x;
    slot.claimerZ = member.pose.z;

    const dropoffSpotIndex = pickConsistentDropoffIndex(spot.index);
    const dropoff = FARE_SPOTS[dropoffSpotIndex] ?? FARE_SPOTS[0];
    member.race.carriedFare = {
      slotId: slot.slotId,
      pickupSpotIndex: spot.index,
      dropoffSpotIndex: dropoff.index,
    };

    this.send(member.ws, {
      type: 'fare_assigned',
      slotId: slot.slotId,
      pickupSpotIndex: spot.index,
      dropoffSpotIndex: dropoff.index,
      dropoffName: dropoff.name,
      x: dropoff.x,
      z: dropoff.z,
      routeMeters: manhattanRouteMeters(spot.x, spot.z, dropoff.x, dropoff.z),
    });

    this.broadcastRaceState(room, now);
  }

  private handleCompleteDropoff(ws: WebSocket): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;

    const now = Date.now();
    if (member.race.respawningUntil > now || !member.race.carriedFare || !member.pose) return;

    const dropoff = FARE_SPOTS[member.race.carriedFare.dropoffSpotIndex];
    if (!dropoff) return;

    const dx = member.pose.x - dropoff.x;
    const dz = member.pose.z - dropoff.z;
    if (dx * dx + dz * dz > COMPLETE_DROPOFF_TOLERANCE_SQ) return;

    member.race.carriedFare = null;
    member.race.faresDone += 1;
    member.race.score += MP_DROPOFF_BONUS_SCORE;

    const nowTotalFares = room.members.reduce((sum, m) => sum + m.race.faresDone, 0);
    const nextHeat = Math.min(5, 1 + nowTotalFares);
    if (nextHeat > room.matchState.policeSim.heatLevel) {
      room.matchState.policeSim.step(
        0,
        now,
        now - room.matchState.startedAt,
        this.toSimPlayers(room, now),
        this.createPoliceCallbacks(room, now),
      );
    }

    this.send(member.ws, {
      type: 'fare_delivered',
      faresDone: member.race.faresDone,
      faresRequired: room.fareTarget,
      bonusScore: MP_DROPOFF_BONUS_SCORE,
    });

    this.broadcastRaceState(room, now);

    if (member.race.faresDone >= room.fareTarget) {
      this.endMatch(room, member.id, 'target_reached');
    }
  }

  private handleClaimCrate(ws: WebSocket, crateIdRaw: unknown): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;
    if (typeof crateIdRaw !== 'number' || !Number.isInteger(crateIdRaw)) return;
    if (crateIdRaw < 0 || crateIdRaw >= room.matchState.crates.length) return;

    const now = Date.now();
    if (member.race.respawningUntil > now || !member.pose) return;

    const crate = room.matchState.crates[crateIdRaw];
    if (!crate || !crate.active) return;

    const dx = member.pose.x - crate.x;
    const dz = member.pose.z - crate.z;
    if (dx * dx + dz * dz > CLAIM_CRATE_TOLERANCE_SQ) return;

    crate.active = false;
    crate.respawnAt = now + MP_CRATE_RESPAWN_MS;

    const maxAmmo = MP_ITEMS_MAX_AMMO[crate.itemId];
    member.race.equippedItem = crate.itemId;
    member.race.ammo = maxAmmo;

    this.send(member.ws, {
      type: 'crate_granted',
      crateId: crate.crateId,
      itemId: crate.itemId,
      ammo: maxAmmo,
      maxAmmo,
    });

    this.broadcastRaceState(room, now);
  }

  private handleUseItem(ws: WebSocket, msg: Extract<ClientMessage, { type: 'use_item' }>): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;

    const now = Date.now();
    if (member.race.respawningUntil > now) return;
    if (!member.race.equippedItem || member.race.ammo <= 0) return;

    const limit = PROTOCOL_WORLD_HALF_SIZE + 20;
    const nums = [msg.x, msg.y, msg.z, msg.yaw];
    if (
      nums.some((n) => typeof n !== 'number' || !Number.isFinite(n)) ||
      Math.abs(msg.x) > limit ||
      Math.abs(msg.z) > limit ||
      msg.y < -10 ||
      msg.y > 60
    ) {
      return;
    }

    const usedItem = member.race.equippedItem;
    member.race.ammo -= 1;
    if (member.race.ammo <= 0) {
      member.race.ammo = 0;
      member.race.equippedItem = null;
    }

    this.send(member.ws, {
      type: 'item_inventory',
      itemId: member.race.equippedItem,
      ammo: member.race.ammo,
      maxAmmo: member.race.equippedItem ? MP_ITEMS_MAX_AMMO[member.race.equippedItem] : 0,
    });

    const payload = {
      type: 'item_used' as const,
      playerId: member.id,
      itemId: usedItem,
      x: msg.x,
      y: msg.y,
      z: msg.z,
      yaw: msg.yaw,
    };
    if (usedItem === 'rocket' && member.pose?.invisible === true) {
      this.send(member.ws, payload);
    } else {
      this.broadcast(room, payload);
    }

    room.matchState.policeSim.spawnItem(
      member.id,
      usedItem,
      msg.x,
      msg.y,
      msg.z,
      msg.yaw,
      this.toSimPlayers(room, now),
      now,
      this.createPoliceCallbacks(room, now),
    );
  }

  private handleUseSkill(ws: WebSocket, msg: Extract<ClientMessage, { type: 'use_skill' }>): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;
    if (!isValidMpSkillAction(msg.action)) return;

    const now = Date.now();
    if (member.race.respawningUntil > now) return;

    const limit = PROTOCOL_WORLD_HALF_SIZE + 20;
    const nums = [msg.x, msg.y, msg.z, msg.yaw];
    if (
      nums.some((n) => typeof n !== 'number' || !Number.isFinite(n)) ||
      Math.abs(msg.x) > limit ||
      Math.abs(msg.z) > limit ||
      msg.y < -10 ||
      msg.y > 60
    ) {
      return;
    }

    const ok = room.matchState.policeSim.handleSkillAction(
      member.id,
      msg.action,
      msg.x,
      msg.y,
      msg.z,
      msg.yaw,
      this.toSimPlayers(room, now),
      now,
      this.createPoliceCallbacks(room, now),
      msg.durationMs,
    );
    if (!ok) return;

    if (msg.action === 'invisible' && member.pose) {
      member.pose.invisible = true;
    }

    if (
      msg.action === 'invisible' ||
      msg.action === 'tar_drop' ||
      msg.action === 'road_blocker' ||
      member.pose?.invisible === true
    ) {
      return;
    }

    const clampedApexDurationMs =
      msg.action === 'apex_drifter'
        ? msg.durationMs === 8000
          ? 8000
          : msg.durationMs === 5000
            ? 5000
            : 3000
        : undefined;

    this.broadcast(room, {
      type: 'skill_used',
      playerId: member.id,
      action: msg.action,
      x: msg.x,
      y: msg.y,
      z: msg.z,
      yaw: msg.yaw,
      ...(clampedApexDurationMs !== undefined ? { durationMs: clampedApexDurationMs } : {}),
    });
  }

  private handlePvpRam(ws: WebSocket, msg: Extract<ClientMessage, { type: 'pvp_ram' }>): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;
    if (typeof msg.targetId !== 'string' || msg.targetId === member.id) return;
    if (
      typeof msg.closingSpeed !== 'number' ||
      !Number.isFinite(msg.closingSpeed) ||
      typeof msg.nx !== 'number' ||
      !Number.isFinite(msg.nx) ||
      typeof msg.nz !== 'number' ||
      !Number.isFinite(msg.nz)
    ) {
      return;
    }

    const target = room.members.find((m) => m.id === msg.targetId);
    if (!target) return;

    const now = Date.now();
    const simPlayers = this.toSimPlayers(room, now);
    const attackerInput = simPlayers.find((p) => p.id === member.id);
    const targetInput = simPlayers.find((p) => p.id === target.id);
    if (!attackerInput || !targetInput) return;

    room.matchState.policeSim.handlePvpRam(
      attackerInput,
      targetInput,
      msg.closingSpeed,
      msg.nx,
      msg.nz,
      now,
      this.createPoliceCallbacks(room, now),
    );
  }

  private handlePlayerWrecked(ws: WebSocket, reasonRaw: unknown): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;
    if (!isValidWreckReason(reasonRaw)) return;

    const now = Date.now();
    if (member.race.respawningUntil > now) return;

    room.matchState.policeSim.recordPlayerWrecked(member.id, this.toSimPlayers(room, now), now);
    room.matchState.policeSim.clearPlayerOnRespawnOrLeave(member.id);

    member.race.carriedFare = null;
    member.race.respawningUntil = now + MP_RESPAWN_COOLDOWN_MS;
    member.race.protectedUntil = 0;
    if (member.pose) {
      member.pose.respawning = true;
      member.pose.speed = 0;
      member.pose.invisible = false;
      member.pose.protected = false;
    }

    this.broadcastRaceState(room, now);
  }

  private handleReportScore(ws: WebSocket, deltaRaw: unknown): void {
    const context = this.getMemberContext(ws);
    if (!context) return;
    const { room, member } = context;
    if (room.phase !== 'playing' || !room.matchState) return;
    if (typeof deltaRaw !== 'number' || !Number.isFinite(deltaRaw)) return;

    const rounded = Math.round(deltaRaw);
    if (rounded < 1) return;
    const delta = Math.min(MP_DRIFT_SCORE_REPORT_MAX, rounded);

    const now = Date.now();
    const lastReport = room.matchState.lastScoreReportAt.get(member.id) ?? 0;
    if (now - lastReport < 120) return;
    room.matchState.lastScoreReportAt.set(member.id, now);

    member.race.score += delta;
    this.broadcastRaceState(room, now);
  }

  private broadcastWorldState(room: RoomRecord): void {
    if (room.phase !== 'playing' || room.members.length === 0 || !room.matchState) return;

    const now = Date.now();
    const rawDt = (now - room.matchState.lastSimStepAt) / 1000;
    room.matchState.lastSimStepAt = now;
    const dt = Math.max(0.01, Math.min(0.1, rawDt));

    const simPlayers = this.toSimPlayers(room, now);
    room.matchState.policeSim.step(
      dt,
      now,
      now - room.matchState.startedAt,
      simPlayers,
      this.createPoliceCallbacks(room, now),
    );

    const poses: RemotePoseEntry[] = [];
    for (const member of room.members) {
      if (!member.pose) continue;
      poses.push({
        id: member.id,
        ...member.pose,
      });
    }

    const cops: PoliceUnitSnapshot[] = room.matchState.policeSim.getPoliceSnapshots();

    this.broadcast(room, {
      type: 'world_state',
      serverTime: now,
      poses,
      cops,
    });
  }

  private toSimPlayers(room: RoomRecord, now: number): SimPlayerInput[] {
    return room.members.map((m) => ({
      id: m.id,
      skillId: m.state.skillId,
      pose: m.pose,
      respawning: m.race.respawningUntil > now,
      faresDone: m.race.faresDone,
    }));
  }

  private createPoliceCallbacks(room: RoomRecord, now: number): PoliceSimCallbacks {
    return {
      onPlayerHit: (hit) => {
        this.broadcast(room, {
          type: 'player_hit',
          ...hit,
        });
      },
      onPlayerBusted: (playerId) => {
        const target = room.members.find((m) => m.id === playerId);
        if (!target || target.race.respawningUntil > now) return;
        room.matchState?.policeSim.recordPlayerWrecked(playerId, this.toSimPlayers(room, now), now);
        room.matchState?.policeSim.clearPlayerOnRespawnOrLeave(playerId);
        target.race.carriedFare = null;
        target.race.respawningUntil = now + MP_RESPAWN_COOLDOWN_MS;
        target.race.protectedUntil = 0;
        if (target.pose) {
          target.pose.respawning = true;
          target.pose.speed = 0;
          target.pose.invisible = false;
          target.pose.protected = false;
        }
        this.broadcast(room, {
          type: 'player_busted',
          playerId,
        });
        this.broadcastRaceState(room, now);
      },
      onPoliceEvent: (ev) => {
        this.broadcast(room, {
          type: 'police_event',
          ...ev,
        });
        this.broadcastRaceState(room, now);
      },
      onScoreAward: (playerId, delta) => {
        const target = room.members.find((m) => m.id === playerId);
        if (!target || delta <= 0) return;
        target.race.score += delta;
        this.broadcastRaceState(room, now);
      },
      onTarSpawned: (ownerId, x, z) => {
        this.broadcast(room, {
          type: 'tar_spawned',
          ownerId,
          x,
          z,
        });
      },
      onRoadBlockerSpawned: (ownerId, x, z, spanAxis, durationSec) => {
        this.broadcast(room, {
          type: 'road_blocker_spawned',
          ownerId,
          x,
          z,
          spanAxis,
          durationSec,
        });
      },
    };
  }

  private removeSocket(ws: WebSocket, reason: 'left' | 'disconnected'): void {
    const membership = this.socketMembership.get(ws);
    if (!membership) return;
    this.socketMembership.delete(ws);

    const room = this.rooms.get(membership.roomCode);
    if (!room) return;

    const idx = room.members.findIndex((m) => m.id === membership.playerId);
    if (idx === -1) return;
    const [removed] = room.members.splice(idx, 1);

    if (room.members.length === 0) {
      this.stopRoomTimers(room);
      room.matchState = null;
      this.rooms.delete(room.code);
      return;
    }

    if (room.phase === 'playing' && room.matchState) {
      room.matchState.policeSim.removePlayer(membership.playerId);
      room.matchState.departedStandings.push({
        id: removed.id,
        name: removed.state.name,
        colorId: removed.state.colorId,
        faresDone: removed.race.faresDone,
        score: removed.race.score,
        connected: false,
      });
    }

    if (room.hostId === membership.playerId) {
      room.hostId = room.members[0].id;
      this.broadcast(room, {
        type: 'host_changed',
        hostId: room.hostId,
      });
    }

    this.broadcast(room, {
      type: 'player_left',
      playerId: membership.playerId,
      reason,
    });

    if (room.phase === 'playing') {
      if (room.members.length < 2) {
        this.endMatch(room, room.members[0].id, 'opponents_left');
        return;
      }
      this.broadcast(room, {
        type: 'room_updated',
        room: this.toSnapshot(room),
      });
      this.broadcastRaceState(room, Date.now());
      return;
    }

    this.broadcast(room, {
      type: 'room_updated',
      room: this.toSnapshot(room),
    });
  }

  private getMemberContext(ws: WebSocket): { room: RoomRecord; member: RoomMember } | null {
    const membership = this.socketMembership.get(ws);
    if (!membership) return null;
    const room = this.rooms.get(membership.roomCode);
    if (!room) {
      this.socketMembership.delete(ws);
      return null;
    }
    const member = room.members.find((m) => m.id === membership.playerId);
    if (!member) {
      this.socketMembership.delete(ws);
      return null;
    }
    return { room, member };
  }

  private allocateSlotIndex(room: RoomRecord): 0 | 1 | 2 | 3 | null {
    const used = new Set(room.members.map((m) => m.state.slotIndex));
    for (const slot of [0, 1, 2, 3] as const) {
      if (!used.has(slot)) return slot;
    }
    return null;
  }

  private pickColorForJoiner(
    room: RoomRecord,
    requested: unknown,
    slotIndex: 0 | 1 | 2 | 3,
  ): string {
    const used = new Set(room.members.map((m) => m.state.colorId));
    if (isValidColorId(requested) && !used.has(requested)) {
      return requested;
    }
    const free = SIKE_KAR_COLORS.find((c) => !used.has(c.id));
    if (free) return free.id;
    return isValidColorId(requested)
      ? requested
      : SIKE_KAR_COLORS[slotIndex % SIKE_KAR_COLORS.length].id;
  }

  private validatePose(raw: Extract<ClientMessage, { type: 'pose' }>): PlayerPoseSample | null {
    const limit = PROTOCOL_WORLD_HALF_SIZE + 20;
    const nums = [
      raw.t,
      raw.x,
      raw.y,
      raw.z,
      raw.yaw,
      raw.rollAngle,
      raw.pitchAngle,
      raw.speed,
      raw.steerVisual,
      raw.bellSeq,
    ];
    if (nums.some((n) => typeof n !== 'number' || !Number.isFinite(n))) {
      return null;
    }
    if (
      Math.abs(raw.x) > limit ||
      Math.abs(raw.z) > limit ||
      raw.y < -10 ||
      raw.y > 60
    ) {
      return null;
    }
    if (
      typeof raw.isDrifting !== 'boolean' ||
      typeof raw.boostActive !== 'boolean' ||
      typeof raw.invisible !== 'boolean' ||
      typeof raw.respawning !== 'boolean' ||
      typeof raw.protected !== 'boolean'
    ) {
      return null;
    }

    return {
      t: raw.t,
      x: raw.x,
      y: raw.y,
      z: raw.z,
      yaw: raw.yaw,
      rollAngle: Math.max(-1.2, Math.min(1.2, raw.rollAngle)),
      pitchAngle: Math.max(-1.2, Math.min(1.2, raw.pitchAngle)),
      speed: Math.max(-40, Math.min(80, raw.speed)),
      steerVisual: Math.max(-1.5, Math.min(1.5, raw.steerVisual)),
      isDrifting: raw.isDrifting,
      boostActive: raw.boostActive,
      invisible: raw.invisible,
      respawning: raw.respawning,
      protected: raw.protected,
      bellSeq: Math.max(0, Math.floor(raw.bellSeq)),
    };
  }

  private stopRoomTimers(room: RoomRecord): void {
    if (room.tickTimer) {
      clearInterval(room.tickTimer);
      room.tickTimer = null;
    }
    if (room.matchState?.matchTimer) {
      clearInterval(room.matchState.matchTimer);
      room.matchState.matchTimer = null;
    }
  }

  private createInitialMatchState(now: number): MatchState {
    const [spot0, spot1] = this.pickInitialSharedPickups();
    const pickups: ServerPickupSlot[] = [
      { slotId: 0, spotIndex: spot0, active: true, respawnAt: 0, claimerX: null, claimerZ: null },
      { slotId: 1, spotIndex: spot1, active: true, respawnAt: 0, claimerX: null, claimerZ: null },
    ];
    const crates: ServerCrateSlot[] = ITEM_CRATE_SPOTS.map(([x, z], crateId) => ({
      crateId,
      x,
      z,
      itemId: rollMpItemId(),
      active: true,
      respawnAt: 0,
    }));

    return {
      startedAt: now,
      lastSimStepAt: now,
      pickups,
      crates,
      policeSim: new PoliceRoomSim(),
      matchTimer: null,
      lastPeriodicSyncAt: now,
      lastAnyBustedActive: false,
      lastAnyRoleModelWanted: false,
      lastScoreReportAt: new Map(),
      departedStandings: [],
    };
  }

  private pickInitialSharedPickups(): [number, number] {
    const candidates = FARE_SPOTS.filter((s) => Math.hypot(s.x, s.z - 38) >= 65);
    const pool = candidates.length >= MP_SHARED_PICKUP_COUNT ? candidates : [...FARE_SPOTS];
    const first = pool[crypto.randomInt(pool.length)];
    const secondPool = pool.filter(
      (s) => s.index !== first.index && Math.hypot(s.x - first.x, s.z - first.z) >= 95,
    );
    const secondFallback = pool.filter((s) => s.index !== first.index);
    const finalSecondPool = secondPool.length > 0 ? secondPool : secondFallback;
    const second = finalSecondPool[crypto.randomInt(finalSecondPool.length)] ?? FARE_SPOTS[1];
    return [first.index, second.index];
  }

  private pickReplacementPickupSpot(
    otherSpotIndex: number,
    claimerX: number | null,
    claimerZ: number | null,
  ): number {
    const preferred = FARE_SPOTS.filter((s) => {
      if (s.index === otherSpotIndex) return false;
      if (claimerX !== null && claimerZ !== null) {
        return Math.hypot(s.x - claimerX, s.z - claimerZ) >= 65;
      }
      return true;
    });
    const fallback = FARE_SPOTS.filter((s) => s.index !== otherSpotIndex);
    const pool = preferred.length > 0 ? preferred : fallback;
    return pool[crypto.randomInt(pool.length)].index;
  }

  private pickSafeRespawnPoint(room: RoomRecord, respawningMemberId: string): RespawnPoint {
    const activeRivalPoses = room.members
      .filter((m) => m.id !== respawningMemberId && m.pose && !m.pose.respawning)
      .map((m) => m.pose!);

    if (activeRivalPoses.length === 0) {
      return MP_RESPAWN_POINTS[crypto.randomInt(MP_RESPAWN_POINTS.length)];
    }

    const safe: RespawnPoint[] = [];
    let bestPoint = MP_RESPAWN_POINTS[0];
    let bestMinDist = -1;

    for (const pt of MP_RESPAWN_POINTS) {
      let minDist = Infinity;
      for (const pose of activeRivalPoses) {
        const d = Math.hypot(pt.x - pose.x, pt.z - pose.z);
        if (d < minDist) minDist = d;
      }
      if (minDist >= 28) {
        safe.push(pt);
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestPoint = pt;
      }
    }

    if (safe.length > 0) {
      return safe[crypto.randomInt(safe.length)];
    }
    return bestPoint;
  }

  private tickMatchState(room: RoomRecord): void {
    const match = room.matchState;
    if (room.phase !== 'playing' || !match) return;

    const now = Date.now();
    let dirty = false;

    for (const slot of match.pickups) {
      if (!slot.active && slot.respawnAt > 0 && now >= slot.respawnAt) {
        const other = match.pickups[slot.slotId === 0 ? 1 : 0];
        slot.spotIndex = this.pickReplacementPickupSpot(
          other.spotIndex,
          slot.claimerX,
          slot.claimerZ,
        );
        slot.active = true;
        slot.respawnAt = 0;
        slot.claimerX = null;
        slot.claimerZ = null;
        dirty = true;
      }
    }

    for (const crate of match.crates) {
      if (!crate.active && crate.respawnAt > 0 && now >= crate.respawnAt) {
        crate.itemId = rollMpItemId();
        crate.active = true;
        crate.respawnAt = 0;
        dirty = true;
      }
    }

    let anyRespawning = false;
    for (const member of room.members) {
      if (member.race.respawningUntil > 0) {
        if (now >= member.race.respawningUntil) {
          member.race.respawningUntil = 0;
          member.race.protectedUntil = now + MP_SPAWN_PROTECTION_MS;
          match.policeSim.clearPlayerOnRespawnOrLeave(member.id);
          const pt = this.pickSafeRespawnPoint(room, member.id);
          member.pose = {
            t: now,
            x: pt.x,
            y: 0,
            z: pt.z,
            yaw: pt.yaw,
            rollAngle: 0,
            pitchAngle: 0,
            speed: 0,
            steerVisual: 0,
            isDrifting: false,
            boostActive: false,
            invisible: false,
            respawning: false,
            protected: true,
            bellSeq: member.pose?.bellSeq ?? 0,
          };
          this.broadcast(room, {
            type: 'player_respawned',
            playerId: member.id,
            x: pt.x,
            z: pt.z,
            yaw: pt.yaw,
            protectionMs: MP_SPAWN_PROTECTION_MS,
          });
          dirty = true;
        } else {
          anyRespawning = true;
        }
      }
    }

    const anyBustedActive = room.members.some(
      (m) => match.policeSim.getPlayerBustedProgress(m.id) > 0,
    );
    const anyRoleModelWanted = room.members.some(
      (m) => match.policeSim.getPlayerRoleModelWantedSec(m.id) > 0,
    );
    const bustedTransitioned = anyBustedActive || match.lastAnyBustedActive;
    const roleModelTransitioned = anyRoleModelWanted !== match.lastAnyRoleModelWanted;
    match.lastAnyBustedActive = anyBustedActive;
    match.lastAnyRoleModelWanted = anyRoleModelWanted;
    const dispatchCountdownActive =
      now - match.startedAt < MP_POLICE_DISPATCH_DELAY_MS;
    if (
      dirty ||
      bustedTransitioned ||
      roleModelTransitioned ||
      ((anyRespawning || dispatchCountdownActive || anyRoleModelWanted) &&
        now - match.lastPeriodicSyncAt >= RACE_PERIODIC_SYNC_MS)
    ) {
      this.broadcastRaceState(room, now);
    } else if (now - match.lastPeriodicSyncAt >= RACE_PERIODIC_SYNC_MS * 2) {
      this.broadcastRaceState(room, now);
    }
  }

  private toRaceStateSnapshot(room: RoomRecord, now: number): RaceStateSnapshot {
    const match = room.matchState;
    const pickups: SharedPickupSlot[] = match
      ? match.pickups.map((p) => ({
          slotId: p.slotId,
          spotIndex: p.spotIndex,
          active: p.active,
        }))
      : [];
    const crates: SharedCrateSlot[] = match
      ? match.crates.map((c) => ({
          crateId: c.crateId,
          x: c.x,
          z: c.z,
          itemId: c.itemId,
          active: c.active,
        }))
      : [];

    const heatLevel = match?.policeSim.heatLevel ?? 1;
    const policeDispatchMsLeft = match
      ? Math.max(0, MP_POLICE_DISPATCH_DELAY_MS - (now - match.startedAt))
      : 0;

    const players: PlayerRaceState[] = room.members
      .map((m) => ({
        id: m.id,
        name: m.state.name,
        colorId: m.state.colorId,
        faresDone: m.race.faresDone,
        score: m.race.score,
        hasPassenger: m.race.carriedFare !== null,
        respawning: m.race.respawningUntil > now,
        respawnMsLeft: Math.max(0, m.race.respawningUntil - now),
        bustedProgress: Math.round(match?.policeSim.getPlayerBustedProgress(m.id) ?? 0),
        roleModelWantedSec:
          Math.round((match?.policeSim.getPlayerRoleModelWantedSec(m.id) ?? 0) * 10) / 10,
      }))
      .sort((a, b) => {
        if (b.faresDone !== a.faresDone) return b.faresDone - a.faresDone;
        if (b.score !== a.score) return b.score - a.score;
        return a.name.localeCompare(b.name);
      });

    return {
      serverTime: now,
      heatLevel,
      policeDispatchMsLeft,
      pickups,
      crates,
      players,
    };
  }

  private broadcastRaceState(room: RoomRecord, now: number): void {
    if (room.phase !== 'playing' || !room.matchState) return;
    room.matchState.lastPeriodicSyncAt = now;
    this.broadcast(room, {
      type: 'race_state',
      ...this.toRaceStateSnapshot(room, now),
    });
  }

  private endMatch(room: RoomRecord, winnerId: string, reason: MatchEndReason): void {
    const now = Date.now();
    const startedAt = room.matchState?.startedAt ?? now;
    const departed = room.matchState?.departedStandings ?? [];

    this.stopRoomTimers(room);

    const combined: Omit<MatchStanding, 'rank'>[] = [
      ...room.members.map((m) => ({
        id: m.id,
        name: m.state.name,
        colorId: m.state.colorId,
        faresDone: m.race.faresDone,
        score: m.race.score,
        connected: true,
      })),
      ...departed,
    ];

    combined.sort((a, b) => {
      if (a.connected !== b.connected) return a.connected ? -1 : 1;
      if (b.faresDone !== a.faresDone) return b.faresDone - a.faresDone;
      if (b.score !== a.score) return b.score - a.score;
      return a.name.localeCompare(b.name);
    });

    const standings: MatchStanding[] = combined.map((entry, idx) => ({
      ...entry,
      rank: idx + 1,
    }));

    room.matchState = null;
    room.phase = 'lobby';
    for (const member of room.members) {
      member.state.ready = false;
      member.race = createInitialMemberRace();
      member.pose = null;
    }

    this.broadcast(room, {
      type: 'match_ended',
      winnerId,
      reason,
      fareTarget: room.fareTarget,
      durationSec: Math.max(1, Math.round((now - startedAt) / 1000)),
      standings,
      room: this.toSnapshot(room),
    });
  }

  private generateUniqueCode(): string {
    for (let attempt = 0; attempt < 200; attempt++) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LEN; i++) {
        code += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Exhausted room codes');
  }

  private generatePlayerId(): string {
    return `p_${crypto.randomBytes(5).toString('hex')}`;
  }

  private toSnapshot(room: RoomRecord): RoomSnapshot {
    return {
      code: room.code,
      hostId: room.hostId,
      phase: room.phase,
      fareTarget: room.fareTarget,
      players: room.members.map((m) => ({ ...m.state })),
    };
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private sendError(ws: WebSocket, code: ServerErrorCode, message: string): void {
    this.send(ws, { type: 'error', code, message });
  }

  private broadcast(room: RoomRecord, msg: ServerMessage): void {
    const payload = JSON.stringify(msg);
    for (const member of room.members) {
      if (member.ws.readyState === member.ws.OPEN) {
        member.ws.send(payload);
      }
    }
  }

  private broadcastExcept(room: RoomRecord, excludedPlayerId: string, msg: ServerMessage): void {
    const payload = JSON.stringify(msg);
    for (const member of room.members) {
      if (member.id !== excludedPlayerId && member.ws.readyState === member.ws.OPEN) {
        member.ws.send(payload);
      }
    }
  }
}
