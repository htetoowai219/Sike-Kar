import * as THREE from 'three';
import { EventBus, FareHudState } from '../types';
import { TownWorld } from '../world/TownWorld';
import { SikeKarController } from '../physics/SikeKarController';
import { SoundEngine } from '../audio/SoundEngine';

interface FareDestination {
  name: string;
  x: number;
  z: number;
}

const FARE_SPOTS: FareDestination[] = [
  { name: 'Market Plaza', x: 96, z: -96 },
  { name: 'Banyan Park', x: 120, z: -48 },
  { name: 'Grand Tea Shop', x: -96, z: -48 },
  { name: 'Heritage Monument', x: -144, z: 14 },
  { name: 'Repair Garage', x: -96, z: 96 },
  { name: 'Drift Arena', x: 96, z: 96 },
  { name: 'South Avenue', x: 48, z: 144 },
  { name: 'West Avenue', x: -144, z: -96 },
  { name: 'East Avenue', x: 144, z: 0 },
];

export class ObjectiveManager {
  private readonly pickupGroup = new THREE.Group();
  private readonly dropoffGroup = new THREE.Group();
  private readonly overheadArrow = new THREE.Group();
  private readonly arrowMat: THREE.MeshStandardMaterial;

  hasPassenger = false;
  faresCompleted = 0;
  requiredFares = 0;

  private pickupPos = new THREE.Vector3();
  private dropoffSpot: FareDestination = FARE_SPOTS[0];
  private spawnCooldown = 0;
  private elapsed = 0;
  private active = false;
  private spawningEnabled = true;
  private canInteract = false;
  private interactAction: 'none' | 'pickup' | 'dropoff' = 'none';

  constructor(
    scene: THREE.Scene,
    private readonly bus: EventBus,
    private readonly sound: SoundEngine,
  ) {
    // Golden Pickup Zone + Waving 3D Passenger Silhouette
    const pRing = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 5.1, 32),
      new THREE.MeshBasicMaterial({ color: 0xf5b942, side: THREE.DoubleSide }),
    );
    pRing.rotation.x = -Math.PI / 2;
    pRing.position.y = 0.04;
    const pBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(4.5, 4.5, 16, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xf5b942,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    pBeam.position.y = 8;

    const npc = new THREE.Group();
    const shirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.22, 0.85, 10),
      new THREE.MeshStandardMaterial({ color: 0xe5a93b }),
    );
    shirt.position.y = 0.85;
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xc68b59 }),
    );
    head.position.y = 1.48;
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.65, 0.14),
      new THREE.MeshStandardMaterial({ color: 0xe5a93b }),
    );
    arm.position.set(0.32, 1.38, 0);
    arm.rotation.z = -0.35;
    npc.add(shirt, head, arm);
    this.pickupGroup.add(pRing, pBeam, npc);
    this.pickupGroup.visible = false;
    scene.add(this.pickupGroup);

    // Jade Dropoff Zone
    const dRing = new THREE.Mesh(
      new THREE.RingGeometry(5.2, 6.3, 32),
      new THREE.MeshBasicMaterial({ color: 0x34d399, side: THREE.DoubleSide }),
    );
    dRing.rotation.x = -Math.PI / 2;
    dRing.position.y = 0.04;
    const dBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(5.6, 5.6, 22, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    dBeam.position.y = 11;
    this.dropoffGroup.add(dRing, dBeam);
    this.dropoffGroup.visible = false;
    scene.add(this.dropoffGroup);

    // Floating directional guide arrow above Sike-Kar
    this.arrowMat = new THREE.MeshStandardMaterial({
      color: 0xf5b942,
      emissive: 0x8a5a00,
      emissiveIntensity: 0.55,
    });
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.7), this.arrowMat);
    shaft.position.z = 0.2;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.55, 8), this.arrowMat);
    cone.rotation.x = -Math.PI / 2;
    cone.position.z = -0.38;
    this.overheadArrow.add(shaft, cone);
    this.overheadArrow.visible = false;
    scene.add(this.overheadArrow);
  }

  reset(requiredFares: number, player: SikeKarController): void {
    this.requiredFares = requiredFares;
    this.faresCompleted = 0;
    this.hasPassenger = false;
    this.spawnCooldown = 0;
    this.active = false;
    this.spawningEnabled = true;
    this.canInteract = false;
    this.interactAction = 'none';
    player.setHasPassenger(false);
    this.pickupGroup.visible = false;
    this.dropoffGroup.visible = false;
    this.overheadArrow.visible = false;
    this.spawnNewPickup(player.position);
    this.emitHud();
  }

  setSpawningEnabled(enabled: boolean): void {
    if (this.spawningEnabled === enabled) return;
    this.spawningEnabled = enabled;
    if (!enabled && !this.hasPassenger) {
      this.active = false;
      this.pickupGroup.visible = false;
      this.overheadArrow.visible = false;
      this.canInteract = false;
      this.interactAction = 'none';
      this.emitHud();
    }
  }

  isQuotaMet(): boolean {
    return this.faresCompleted >= this.requiredFares;
  }

  getActiveTargetPos(): { x: number; z: number; isDropoff: boolean } | null {
    if (!this.active) return null;
    if (this.hasPassenger) {
      return { x: this.dropoffSpot.x, z: this.dropoffSpot.z, isDropoff: true };
    }
    return { x: this.pickupPos.x, z: this.pickupPos.z, isDropoff: false };
  }

  private spawnNewPickup(playerPos: THREE.Vector3): void {
    const candidates = FARE_SPOTS.filter(
      (s) => Math.hypot(s.x - playerPos.x, s.z - playerPos.z) > 65,
    );
    const pick = candidates[Math.floor(Math.random() * candidates.length)] ?? FARE_SPOTS[0];
    this.pickupPos.set(pick.x, 0, pick.z);
    this.pickupGroup.position.copy(this.pickupPos);
    this.pickupGroup.visible = true;
    this.dropoffGroup.visible = false;
    this.hasPassenger = false;
    this.canInteract = false;
    this.interactAction = 'none';
    this.active = true;
    this.arrowMat.color.setHex(0xf5b942);
    this.arrowMat.emissive.setHex(0x8a5a00);
  }

  private chooseDropoff(): void {
    const candidates = FARE_SPOTS.filter(
      (s) => Math.hypot(s.x - this.pickupPos.x, s.z - this.pickupPos.z) > 110,
    );
    this.dropoffSpot = candidates[Math.floor(Math.random() * candidates.length)] ?? FARE_SPOTS[1];
    this.dropoffGroup.position.set(this.dropoffSpot.x, 0, this.dropoffSpot.z);
    this.dropoffGroup.visible = true;
    this.pickupGroup.visible = false;
    this.arrowMat.color.setHex(0x34d399);
    this.arrowMat.emissive.setHex(0x0d7a54);
  }

  update(
    dt: number,
    player: SikeKarController,
    _world: TownWorld,
    interactPressed: boolean,
    onDeliveredBonus: () => void,
  ): void {
    this.elapsed += dt;

    if (!this.active) {
      if (!this.spawningEnabled) return;
      this.spawnCooldown -= dt;
      if (this.spawnCooldown <= 0) {
        this.spawnNewPickup(player.position);
        this.emitHud();
      }
      return;
    }

    // Update overhead arrow pointing toward active Pickup or Dropoff
    const target = this.getActiveTargetPos();
    if (target) {
      this.overheadArrow.visible = true;
      this.overheadArrow.position.set(
        player.position.x,
        player.position.y + 2.55 + Math.sin(this.elapsed * 4) * 0.08,
        player.position.z,
      );
      const yawToTarget = Math.atan2(-(target.x - player.position.x), -(target.z - player.position.z));
      this.overheadArrow.rotation.y = yawToTarget;
    }

    const prevCanInteract = this.canInteract;
    const prevAction = this.interactAction;

    if (!this.hasPassenger) {
      const npc = this.pickupGroup.children[2];
      if (npc) npc.rotation.y = this.elapsed * 1.8;

      const dist = Math.hypot(
        player.position.x - this.pickupPos.x,
        player.position.z - this.pickupPos.z,
      );
      const inZone = dist < 6.0 && player.position.y < 1.2;
      this.canInteract = inZone;
      this.interactAction = inZone ? 'pickup' : 'none';

      if (inZone && interactPressed) {
        this.hasPassenger = true;
        this.canInteract = false;
        this.interactAction = 'none';
        player.setHasPassenger(true);
        this.chooseDropoff();
        this.sound.playFarePickup();
        this.bus.emit('popup', {
          text: `PASSENGER ABOARD! → ${this.dropoffSpot.name.toUpperCase()}`,
          tone: 'gold',
        });
        this.emitHud();
        return;
      }
    } else {
      const dist = Math.hypot(
        player.position.x - this.dropoffSpot.x,
        player.position.z - this.dropoffSpot.z,
      );
      const inZone = dist < 7.0 && player.position.y < 1.2;
      this.canInteract = inZone;
      this.interactAction = inZone ? 'dropoff' : 'none';

      if (inZone && interactPressed) {
        this.hasPassenger = false;
        this.faresCompleted += 1;
        this.active = false;
        this.spawnCooldown = 2.2;
        this.canInteract = false;
        this.interactAction = 'none';
        this.dropoffGroup.visible = false;
        this.overheadArrow.visible = false;
        player.setHasPassenger(false);
        this.sound.playFareDelivered();
        this.bus.emit('scoreChanged', { score: 0, delta: 500 });
        this.bus.emit('floatingText', {
          worldPos: player.position.clone().add(new THREE.Vector3(0, 2.2, 0)),
          text: '+500 FARE!',
          kind: 'score',
        });
        this.bus.emit('popup', { text: 'FARE DELIVERED! +500 · -25% CD', tone: 'heal' });
        onDeliveredBonus();
        this.emitHud();
        return;
      }
    }

    if (prevCanInteract !== this.canInteract || prevAction !== this.interactAction) {
      this.emitHud();
    }
  }

  private emitHud(): void {
    const hud: FareHudState = {
      hasPassenger: this.hasPassenger,
      pickupProgress: this.canInteract ? 1 : 0,
      destinationName: this.hasPassenger ? this.dropoffSpot.name : 'Pickup Waiting',
      faresDone: this.faresCompleted,
      faresRequired: this.requiredFares,
      canInteract: this.canInteract,
      interactAction: this.interactAction,
    };
    this.bus.emit('fareChanged', hud);
  }
}
