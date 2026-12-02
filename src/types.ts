import * as THREE from 'three';

export type GameState = 'title' | 'playing' | 'paused' | 'gameover';

export type GameOverReason = 'busted' | 'wrecked';

export type PlatformMode = 'pc' | 'mobile';
export type MobileControlScheme = 'joystick' | 'buttons';

export interface GameSettings {
  muted: boolean;
  reduceShake: boolean;
  platformMode: PlatformMode;
  mobileControlScheme: MobileControlScheme;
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
}

export const WORLD_HALF_SIZE = 136;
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
