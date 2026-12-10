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
export type SoloDifficulty = 'easy' | 'normal' | 'hard';
export type ApexDriftTier = 2 | 3 | 4;

export function livesForSoloDifficulty(diff: SoloDifficulty): number {
  switch (diff) {
    case 'easy':
      return 3;
    case 'normal':
      return 2;
    case 'hard':
      return 1;
  }
}
export type SkillId =
  | 'boom'
  | 'jump'
  | 'time_trace'
  | 'tar'
  | 'invisible'
  | 'road_blocker'
  | 'accelerate'
  | 'guardian'
  | 'godlike_drifter'
  | 'role_model'
  | 'brute'
  | 'flash';
export type SkillKind = 'active' | 'passive';
export type SkillHighlight = 'none' | 'rammed_boost' | 'rammed_penalty' | 'active_toggle';

export type ItemId = 'spikes' | 'barrel' | 'jammer' | 'rocket';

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
  kind: SkillKind;
  maxCharges?: number;
  mpOnly?: boolean;
  passiveSubtitle?: string;
  icon: string;
  cooldownLabel: string;
  shortDesc: string;
  detailDesc: string;
}

export const SKILLS_CATALOG: Record<SkillId, SkillMeta> = {
  boom: {
    id: 'boom',
    name: 'Boom!',
    kind: 'active',
    maxCharges: 2,
    icon: '/assets/skills/boom.webp',
    cooldownLabel: '18s / chg · ×2',
    shortDesc: 'Speed burst + blast away ramming cops (up to 2 charges).',
    detailDesc:
      'Holds up to 2 charges (starts match with 1). Triggers a 2s speed burst; any police car crowding within 6.8m is violently blasted away and stunned.',
  },
  jump: {
    id: 'jump',
    name: 'Jump!',
    kind: 'active',
    maxCharges: 2,
    icon: '/assets/skills/jump.webp',
    cooldownLabel: '9s / chg · ×2',
    shortDesc: 'Leap over obstacles, gates, tar & cops (up to 2 charges).',
    detailDesc:
      'Holds up to 2 charges (starts match with 1; grounded jumps only, no mid-air double-jump). Launches airborne over cops, closed toll gates, crates, and tar. Escaping while rammed adds +9s cooldown.',
  },
  time_trace: {
    id: 'time_trace',
    name: 'Time Trace',
    kind: 'active',
    icon: '/assets/skills/time-trace.webp',
    cooldownLabel: '20s CD',
    shortDesc: 'Rewind 3s back in position, speed & HP.',
    detailDesc:
      'Snaps back to your exact location, velocity, and HP from 3 seconds ago while clearing the Busted meter.',
  },
  tar: {
    id: 'tar',
    name: 'Tar Spill',
    kind: 'active',
    icon: '/assets/skills/tar.webp',
    cooldownLabel: '3.5–18s (Toggle)',
    shortDesc: 'Spill slowing tar up to 10s (early stop = short CD).',
    detailDesc:
      'Press to spill sticky tar behind you; press again early to shorten cooldown. Slows ANY vehicle on tar by 20%–80%.',
  },
  invisible: {
    id: 'invisible',
    name: 'Invisible',
    kind: 'active',
    icon: '/assets/skills/invisible.webp',
    cooldownLabel: '20s CD',
    shortDesc: 'Vanish 5.5s so police lose lock.',
    detailDesc:
      'Turns your Sike-Kar translucent for 5.5s. Police immediately lose sight and wander randomly until you reappear.',
  },
  road_blocker: {
    id: 'road_blocker',
    name: 'Road Blocker',
    kind: 'active',
    maxCharges: 3,
    icon: '/assets/skills/road-blocker.webp',
    cooldownLabel: '25s / chg · ×3',
    shortDesc: 'Open live map to drop a 5s jump-proof barrier (up to 3 charges).',
    detailDesc:
      'Holds up to 3 charges (starts match with 1). Opens the live town map in Target Mode; confirm any avenue lane to drop a tall 5s barricade that blocks cars and cops and cannot be jumped over. Canceling spends 0 charges.',
  },
  accelerate: {
    id: 'accelerate',
    name: 'Accelerate',
    kind: 'passive',
    passiveSubtitle: 'Nitro Pedal',
    icon: '/assets/skills/accelerate.webp',
    cooldownLabel: 'Passive · Drift Hold',
    shortDesc: 'Hold Drift (or Accel) for 1.5× speed — works straight AND while drifting.',
    detailDesc:
      'Turns Drift into "Accelerate and Drift": holding Drift (or the mobile Accel pad) boosts top speed 1.5× (stacks with Rocket up to 2.25×) both straight ahead AND while drifting (10s drain, 5s idle, 20s recharge). Tea & Fares refill gas; EMP suppresses for 3s.',
  },
  guardian: {
    id: 'guardian',
    name: 'The Guardian',
    kind: 'passive',
    passiveSubtitle: 'Iron Ward',
    icon: '/assets/skills/guardian.webp',
    cooldownLabel: 'Passive · Iron Ward',
    shortDesc: '7s undamaged builds +1 shield/s up to 20 before HP.',
    detailDesc:
      'Staying undamaged for 7.0s regenerates +1 Shield/sec up to 20 max Shield. Incoming hits drain Shield before HP and reset the 7s timer. EMP pauses regen and bypasses Shield for 3s.',
  },
  godlike_drifter: {
    id: 'godlike_drifter',
    name: 'God-Like Drifter',
    kind: 'passive',
    maxCharges: 2,
    passiveSubtitle: 'Apex Drifter',
    icon: '/assets/skills/godlike-drifter.webp',
    cooldownLabel: 'Passive · ×2 · 5/10/15s CD',
    shortDesc:
      '2 charges — Super Slide (3s), Monster (5s), or God-Like (8s) drift grants speed, immunity & 1.5× ram.',
    detailDesc:
      'Holds 2 charges (recharges sequentially). Exiting a Super Slide (3s boost / 5s CD), Monster Drift (5s / 10s CD), or God-Like Sike-Kar (8s / 15s CD) grants 1.35× speed, full damage immunity, and 1.5× PvP ram damage. Suppressed for 3s by EMP.',
  },
  role_model: {
    id: 'role_model',
    name: 'The Role Model',
    kind: 'passive',
    mpOnly: true,
    passiveSubtitle: 'Model Citizen',
    icon: '/assets/skills/role-model.webp',
    cooldownLabel: 'Passive · MP Only',
    shortDesc: 'Cops ignore you unless committing a crime near police.',
    detailDesc:
      'Police ignore you unless you bump/damage a cop or wreck a rival within 42m of police, flagging WANTED for 10s (refreshed near cops). EMP strips immunity for 3s.',
  },
  brute: {
    id: 'brute',
    name: 'The Brute',
    kind: 'passive',
    passiveSubtitle: 'Heavy Rig',
    icon: '/assets/skills/brute.webp',
    cooldownLabel: 'Passive · Heavy Rig',
    shortDesc: '150 HP, 0.75× speed, 2× PvP ram DMG & 50% Tea heal.',
    detailDesc:
      'Built heavy: 150 max HP and 2× PvP ram damage (multiplied after speed calc), traded for 0.75× speed and 50% Lat Phat Yay healing (+12.5 HP). EMP drops ram bonus and sets speed to 1.0× for 3s.',
  },
  flash: {
    id: 'flash',
    name: 'The Flash',
    kind: 'passive',
    passiveSubtitle: 'Blitz Pedal',
    icon: '/assets/skills/flash.webp',
    cooldownLabel: 'Passive · Blitz Pedal',
    shortDesc: '1.25× speed, spike immunity & 50% tar resist; 1.5× DMG taken.',
    detailDesc:
      '1.25× top speed, complete immunity to rival Road Spikes, and 50% reduced tar slowdown—at the cost of 1.5× damage taken from all sources. EMP removes speed, spike, and tar perks for 3s.',
  },
};

export function isPassiveSkill(id: SkillId): boolean {
  return SKILLS_CATALOG[id]?.kind === 'passive';
}

export function isMpOnlySkill(id: SkillId): boolean {
  return Boolean(SKILLS_CATALOG[id]?.mpOnly);
}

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
    shortDesc: '24m EMP pulse — stuns cops (35 DMG, 4.5s) & disables rival spells (3s).',
  },
  rocket: {
    id: 'rocket',
    name: 'Rocket Booster',
    icon: '/assets/items/rocket.webp',
    maxAmmo: 1,
    shortDesc: '1.5× speed for 5s — cannot brake or stop, steer to survive!',
  },
};

export interface SkillHudState {
  skillId: SkillId;
  kind: SkillKind;
  icon: string;
  name: string;
  charges: number;
  maxCharges: number;
  cooldownRemaining: number;
  maxCooldown: number;
  activeRemaining: number;
  maxActive: number;
  disabledRemaining: number;
  highlight: SkillHighlight;
  badgeText: string;
  gasLevel: number;
  gasIdleRemaining: number;
  isAccelerating: boolean;
  targetingActive: boolean;
  isPassive: boolean;
  passiveStatusText: string;
  passiveAlert?: boolean;
  shield: number;
  maxShield: number;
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
  showFps: boolean;
  platformMode: PlatformMode;
  mobileControlScheme: MobileControlScheme;
  selectedMode: GameMode;
  survivalDuration: SurvivalDurationSec;
  soloDifficulty: SoloDifficulty;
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
  healthChanged: {
    health: number;
    maxHealth: number;
    shield?: number;
    maxShield?: number;
    shieldJammed?: boolean;
  };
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
  accelHeld: boolean;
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
