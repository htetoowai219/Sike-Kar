import * as THREE from 'three';

export type GameState =
  | 'landing'
  | 'setup'
  | 'skills'
  | 'settings'
  | 'playing'
  | 'paused'
  | 'gameover';

export type GameOverReason = 'busted' | 'wrecked' | 'survived';

export type GameMode = 'infinite' | 'survival';
export type SurvivalDurationSec = 180 | 300 | 600;
export type SkillId = 'boom' | 'jump' | 'time_trace' | 'tar' | 'invisible';
export type SkillHighlight = 'none' | 'rammed_boost' | 'rammed_penalty' | 'active_toggle';

export type PlatformMode = 'pc' | 'mobile';
export type MobileControlScheme = 'joystick' | 'buttons';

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
    icon: '💥',
    cooldownLabel: '18s CD',
    shortDesc: 'Burst speed + blast away ramming cops.',
    detailDesc:
      'Triggers a massive 2s speed burst. Any police cruiser ramming or crowding within 6.8m is violently blasted away and stunned!',
  },
  jump: {
    id: 'jump',
    name: 'Jump!',
    icon: '🦘',
    cooldownLabel: '9s CD (2× if rammed)',
    shortDesc: 'Leap over obstacles, gates, tar & cops.',
    detailDesc:
      'Launches your Sike-Kar airborne to clear police cars, closed toll gates, crates, and tar puddles. Escaping while being rammed doubles cooldown (18s).',
  },
  time_trace: {
    id: 'time_trace',
    name: 'Time Trace',
    icon: '⏪',
    cooldownLabel: '20s CD',
    shortDesc: 'Rewind 3s back in position, speed & HP.',
    detailDesc:
      'Snaps your Sike-Kar back to where it was 3 seconds ago—restoring your exact position, momentum, and HP from that moment while clearing Busted!',
  },
  tar: {
    id: 'tar',
    name: 'Tar Spill',
    icon: '🛢️',
    cooldownLabel: '3.5–18s CD (Toggle)',
    shortDesc: 'Spill slowing tar for 10s (early stop = shorter CD).',
    detailDesc:
      'Press to spill sticky tar behind you for up to 10s; press again anytime to stop early for a shorter cooldown. Slows ANY vehicle (including you!) by 20%–80%.',
  },
  invisible: {
    id: 'invisible',
    name: 'Invisible',
    icon: '👻',
    cooldownLabel: '20s CD',
    shortDesc: 'Vanish for 5.5s so police lose sight.',
    detailDesc:
      'Turns your Sike-Kar translucent for 5.5s. Police immediately lose lock and wander aimlessly until you reappear.',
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
  skillChanged: SkillHudState;
  extractionChanged: { active: boolean; distMeters: number };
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
  steer: number; // -1 (right) .. +1 (left) matching yaw convention
  drift: boolean;
  lookBack: boolean;
  bellPressed: boolean;
  skillPressed: boolean;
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
