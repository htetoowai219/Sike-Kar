import * as THREE from 'three';

export type GameState =
  | 'landing'
  | 'setup'
  | 'mp_entry'
  | 'mp_lobby'
  | 'guide'
  | 'settings'
  | 'playing'
  | 'paused'
  | 'gameover';

export type SessionMode = 'solo' | 'multiplayer';

export interface RivalRadarMarker {
  id: string;
  x: number;
  z: number;
  yaw: number;
  colorCss: string;
  invisible: boolean;
}

export interface RadarObjectiveMarker {
  x: number;
  z: number;
  isDropoff: boolean;
}

export interface RemoteNameplateData {
  id: string;
  name: string;
  colorCss: string;
  x: number;
  y: number;
  distance: number;
}

export type GameOverReason =
  | 'busted'
  | 'wrecked'
  | 'survived'
  | 'out_of_bounds'
  | 'quota_missed'
  | 'mp_match_over';

export type GameMode = 'infinite' | 'survival';
export type SurvivalDurationSec = 60 | 180 | 300; // 1m (default), 3m, 5m
export type SkillId = 'boom' | 'jump' | 'time_trace' | 'tar' | 'invisible';
export type SkillHighlight = 'none' | 'rammed_boost' | 'rammed_penalty' | 'active_toggle';

export type ItemId = 'spikes' | 'barrel' | 'jammer' | 'firecrackers';

export type PlatformMode = 'pc' | 'mobile';
export type MobileControlScheme = 'joystick' | 'buttons';

export function requiredFaresForDuration(sec: SurvivalDurationSec): number {
  switch (sec) {
    case 60:
      return 1;
    case 180:
      return 3;
    case 300:
      return 5;
  }
}

export interface SkillMeta {
  id: SkillId;
  name: string;
  icon: string;
  cooldownLabel: string;
  shortDesc: string;
  detailDesc: string;
}

export const SKILLS_CATALOG: Record<SkillId, SkillMeta> = {
  boom: {
    id: 'boom',
    name: 'Boom!',
    icon: '/assets/skills/boom.webp',
    cooldownLabel: '18s CD',
    shortDesc: 'Speed burst + blast away ramming cops.',
    detailDesc:
      'Triggers a 2s speed burst. Any police car crowding within 6.8m is violently blasted away and stunned.',
  },
  jump: {
    id: 'jump',
    name: 'Jump!',
    icon: '/assets/skills/jump.webp',
    cooldownLabel: '9s CD (2× rammed)',
    shortDesc: 'Leap over obstacles, gates, tar & cops.',
    detailDesc:
      'Launches airborne over police cars, closed toll gates, crates, and tar. Escaping while rammed doubles cooldown (18s).',
  },
  time_trace: {
    id: 'time_trace',
    name: 'Time Trace',
    icon: '/assets/skills/time-trace.webp',
    cooldownLabel: '20s CD',
    shortDesc: 'Rewind 3s back in position, speed & HP.',
    detailDesc:
      'Snaps back to your exact location, velocity, and HP from 3 seconds ago while clearing the Busted meter.',
  },
  tar: {
    id: 'tar',
    name: 'Tar Spill',
    icon: '/assets/skills/tar.webp',
    cooldownLabel: '3.5–18s (Toggle)',
    shortDesc: 'Spill slowing tar up to 10s (early stop = short CD).',
    detailDesc:
      'Press to spill sticky tar behind you; press again early to shorten cooldown. Slows ANY vehicle on tar by 20%–80%.',
  },
  invisible: {
    id: 'invisible',
    name: 'Invisible',
    icon: '/assets/skills/invisible.webp',
    cooldownLabel: '20s CD',
    shortDesc: 'Vanish 5.5s so police lose lock.',
    detailDesc:
      'Turns your Sike-Kar translucent for 5.5s. Police immediately lose sight and wander randomly until you reappear.',
  },
};

export interface ItemMeta {
  id: ItemId;
  name: string;
  icon: string;
  maxAmmo: number;
  shortDesc: string;
}

export const ITEMS_CATALOG: Record<ItemId, ItemMeta> = {
  spikes: {
    id: 'spikes',
    name: 'Road Spikes',
    icon: '/assets/items/spikes.webp',
    maxAmmo: 2,
    shortDesc: 'Drop spike strip (×2) — instant puncture wreck on police.',
  },
  barrel: {
    id: 'barrel',
    name: 'Rolling Barrel',
    icon: '/assets/items/barrel.webp',
    maxAmmo: 3,
    shortDesc: 'Roll drum backward (×3) — 60 DMG & stun on hit.',
  },
  jammer: {
    id: 'jammer',
    name: 'Signal Jammer',
    icon: '/assets/items/jammer.webp',
    maxAmmo: 1,
    shortDesc: '24m EMP pulse — 35 DMG & 4.5s stun to all nearby cops.',
  },
  firecrackers: {
    id: 'firecrackers',
    name: 'Firecracker Barrage',
    icon: '/assets/items/firecrackers.webp',
    maxAmmo: 1,
    shortDesc: 'RARE: Carpet the road behind you in chain blasts destroying pursuing cops.',
  },
};

export interface SkillHudState {
  skillId: SkillId;
  icon: string;
  name: string;
  cooldownRemaining: number;
  maxCooldown: number;
  activeRemaining: number;
  maxActive: number;
  highlight: SkillHighlight;
  badgeText: string;
}

export interface ItemHudState {
  itemId: ItemId | null;
  icon: string;
  name: string;
  ammo: number;
  maxAmmo: number;
}

export interface FareHudState {
  hasPassenger: boolean;
  pickupProgress: number; // 0..1
  destinationName: string;
  faresDone: number;
  faresRequired: number;
  canInteract: boolean;
  interactAction: 'none' | 'pickup' | 'dropoff';
}

export interface FloatingTextEvent {
  worldPos: THREE.Vector3;
  text: string;
  kind: 'damage' | 'heal' | 'hit_cop' | 'score';
}

export interface GameSettings {
  muted: boolean;
  reduceShake: boolean;
  platformMode: PlatformMode;
  mobileControlScheme: MobileControlScheme;
  selectedMode: GameMode;
  survivalDuration: SurvivalDurationSec;
  selectedSkill: SkillId;
}

export interface AABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  kind?: 'building' | 'pagoda' | 'boundary';
}

export interface RoadNode {
  id: number;
  x: number;
  z: number;
  neighbors: number[];
}

export interface PopupMessage {
  text: string;
  tone: 'gold' | 'danger' | 'heal';
}

export interface GameEvents {
  stateChanged: { state: GameState; reason?: GameOverReason };
  scoreChanged: { score: number; delta: number };
  heatChanged: { heat: number };
  healthChanged: { health: number; maxHealth: number };
  bustedChanged: { progress: number };
  driftChanged: { isDrifting: boolean; charge: number; tier: 0 | 1 | 2; boostActive: boolean };
  driftCallout: {
    phase: 'live' | 'rank_up' | 'cash_in' | 'clear';
    points: number;
    combo: number;
    comboTimeFrac: number;
    rankLabel: string;
    tier: 0 | 1 | 2 | 3 | 4;
  };
  skillChanged: SkillHudState;
  itemChanged: ItemHudState;
  fareChanged: FareHudState;
  floatingText: FloatingTextEvent;
  extractionChanged: { active: boolean; distMeters: number; quotaMet: boolean; faresLeft: number };
  graceChanged: { waitingForInput: boolean; graceSeconds: number };
  perimeterWarning: { active: boolean; secondsLeft: number };
  repairProgress: { active: boolean; progress: number };
  popup: PopupMessage;
  settingsChanged: GameSettings;
}

export class EventBus {
  private listeners = new Map<keyof GameEvents, Set<(payload: never) => void>>();

  on<K extends keyof GameEvents>(event: K, fn: (payload: GameEvents[K]) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn as (payload: never) => void);
    return () => {
      set?.delete(fn as (payload: never) => void);
    };
  }

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      (fn as (p: GameEvents[K]) => void)(payload);
    }
  }
}

export interface InputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  drift: boolean;
  lookBack: boolean;
  bellPressed: boolean;
  skillPressed: boolean;
  itemPressed: boolean;
  interactPressed: boolean;
}

export const WORLD_HALF_SIZE = 216;
export const SIKE_KAR_RADIUS = 1.12;
export const POLICE_RADIUS = 1.68;

export function forwardFromYaw(yaw: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(-Math.sin(yaw), 0, -Math.cos(yaw));
}

export function rightFromYaw(yaw: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(Math.cos(yaw), 0, -Math.sin(yaw));
}

export function normalizeAngle(a: number): number {
  let angle = a;
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}
