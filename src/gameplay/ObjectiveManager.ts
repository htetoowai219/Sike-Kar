import * as THREE from 'three';
import { EventBus, FareHudState } from '../types';
import { FARE_SPOTS, FareLandmark, SharedPickupSlot } from '../shared/protocol';
import { TownWorld } from '../world/TownWorld';
import { SikeKarController } from '../physics/SikeKarController';
import { SoundEngine } from '../audio/SoundEngine';

interface MpPickupEntry {
  slotId: 0 | 1;
  spotIndex: number;
  active: boolean;
}

export class ObjectiveManager {
  private readonly pickupGroups: [THREE.Group, THREE.Group];
  private readonly dropoffGroup = new THREE.Group();
  private readonly overheadArrow = new THREE.Group();
  private readonly arrowMat: THREE.MeshStandardMaterial;

  hasPassenger = false;
  faresCompleted = 0;
  requiredFares = 0;

  private pickupPos = new THREE.Vector3();
  private dropoffSpot: FareLandmark = FARE_SPOTS[0];
  private spawnCooldown = 0;
  private elapsed = 0;
  private active = false;
  private spawningEnabled = true;
  private canInteract = false;
  private interactAction: 'none' | 'pickup' | 'dropoff' = 'none';

  // Multiplayer shared pickups & personal drop-off state
  private multiplayerMode = false;
  private mpPickups: [MpPickupEntry, MpPickupEntry] = [
    { slotId: 0, spotIndex: 0, active: false },
    { slotId: 1, spotIndex: 1, active: false },
  ];
  private mpAssignedDropoff: FareLandmark | null = null;
  private mpClaimSentForSlot: 0 | 1 | null = null;
  private mpDropoffSent = false;

  constructor(
    scene: THREE.Scene,
    private readonly bus: EventBus,
    private readonly sound: SoundEngine,
  ) {
    this.pickupGroups = [this.createPickupMeshGroup(), this.createPickupMeshGroup()];
    for (const g of this.pickupGroups) {
      g.visible = false;
      scene.add(g);
    }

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

  private createPickupMeshGroup(): THREE.Group {
    const group = new THREE.Group();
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
    group.add(pRing, pBeam, npc);
    return group;
  }

  reset(requiredFares: number, player: SikeKarController): void {
    this.multiplayerMode = false;
    this.requiredFares = requiredFares;
    this.faresCompleted = 0;
    this.hasPassenger = false;
    this.spawnCooldown = 0;
    this.active = false;
    this.spawningEnabled = true;
    this.canInteract = false;
    this.interactAction = 'none';
    this.mpAssignedDropoff = null;
    this.mpClaimSentForSlot = null;
    this.mpDropoffSent = false;
    player.setHasPassenger(false);
    this.pickupGroups[0].visible = false;
    this.pickupGroups[1].visible = false;
    this.dropoffGroup.visible = false;
    this.overheadArrow.visible = false;
    this.spawnNewPickup(player.position);
    this.emitHud();
  }

  resetMultiplayer(
    requiredFares: number,
    pickups: SharedPickupSlot[],
    player: SikeKarController,
  ): void {
    this.multiplayerMode = true;
    this.requiredFares = requiredFares;
    this.faresCompleted = 0;
    this.hasPassenger = false;
    this.spawnCooldown = 0;
    this.active = true;
    this.spawningEnabled = true;
    this.canInteract = false;
    this.interactAction = 'none';
    this.mpAssignedDropoff = null;
    this.mpClaimSentForSlot = null;
    this.mpDropoffSent = false;
    player.setHasPassenger(false);
    this.dropoffGroup.visible = false;
    this.overheadArrow.visible = false;
    this.syncSharedPickups(pickups);
    this.emitHud();
  }

  syncSharedPickups(pickups: SharedPickupSlot[]): void {
    for (const entry of pickups) {
      const slot = this.mpPickups[entry.slotId];
      if (!slot) continue;
      if (slot.active !== entry.active || slot.spotIndex !== entry.spotIndex) {
        if (this.mpClaimSentForSlot === entry.slotId) {
          this.mpClaimSentForSlot = null;
        }
      }
      slot.spotIndex = entry.spotIndex;
      slot.active = entry.active;
      const group = this.pickupGroups[entry.slotId];
      const landmark = FARE_SPOTS[entry.spotIndex];
      if (entry.active && landmark) {
        group.position.set(landmark.x, 0, landmark.z);
        group.visible = true;
      } else {
        group.visible = false;
      }
    }
    this.emitHud();
  }

  setAssignedDropoff(dropoffSpotIndex: number, player: SikeKarController): void {
    const landmark = FARE_SPOTS[dropoffSpotIndex] ?? FARE_SPOTS[0];
    this.hasPassenger = true;
    this.mpAssignedDropoff = landmark;
    this.dropoffSpot = landmark;
    this.mpClaimSentForSlot = null;
    this.mpDropoffSent = false;
    this.canInteract = false;
    this.interactAction = 'none';
    player.setHasPassenger(true);
    this.dropoffGroup.position.set(landmark.x, 0, landmark.z);
    this.dropoffGroup.visible = true;
    this.arrowMat.color.setHex(0x34d399);
    this.arrowMat.emissive.setHex(0x0d7a54);
    this.sound.playFarePickup();
    this.bus.emit('popup', {
      text: `PASSENGER ABOARD! → ${landmark.name.toUpperCase()}`,
      tone: 'gold',
    });
    this.emitHud();
  }

  onMpFareDelivered(
    faresDone: number,
    bonusScore: number,
    player: SikeKarController,
  ): void {
    this.hasPassenger = false;
    this.faresCompleted = faresDone;
    this.mpAssignedDropoff = null;
    this.mpDropoffSent = false;
    this.canInteract = false;
    this.interactAction = 'none';
    this.dropoffGroup.visible = false;
    player.setHasPassenger(false);
    this.sound.playFareDelivered();
    this.bus.emit('floatingText', {
      worldPos: player.position.clone().add(new THREE.Vector3(0, 2.2, 0)),
      text: `+${bonusScore} FARE!`,
      kind: 'score',
    });
    this.bus.emit('popup', {
      text: `FARE DELIVERED! +${bonusScore} · -25% CD`,
      tone: 'heal',
    });
    this.emitHud();
  }

  dropMpPassengerOnWreck(player: SikeKarController): void {
    const dropped = this.hasPassenger;
    this.hasPassenger = false;
    this.mpAssignedDropoff = null;
    this.mpClaimSentForSlot = null;
    this.mpDropoffSent = false;
    this.canInteract = false;
    this.interactAction = 'none';
    this.dropoffGroup.visible = false;
    this.overheadArrow.visible = false;
    player.setHasPassenger(false);
    if (dropped) {
      this.emitHud();
    }
  }

  dropSoloPassengerOnWreck(player: SikeKarController): void {
    const dropped = this.hasPassenger;
    this.hasPassenger = false;
    this.canInteract = false;
    this.interactAction = 'none';
    this.dropoffGroup.visible = false;
    this.overheadArrow.visible = false;
    if (dropped) {
      this.active = false;
      this.pickupGroups[0].visible = false;
      this.pickupGroups[1].visible = false;
    }
    player.setHasPassenger(false);
    if (!this.multiplayerMode && !this.active && this.spawningEnabled) {
      this.spawnCooldown = 1.0;
    }
    if (dropped) {
      this.emitHud();
    }
  }

  setSpawningEnabled(enabled: boolean): void {
    if (this.spawningEnabled === enabled) return;
    this.spawningEnabled = enabled;
    if (!enabled && !this.hasPassenger) {
      this.active = false;
      this.pickupGroups[0].visible = false;
      this.pickupGroups[1].visible = false;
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
    if (this.multiplayerMode) {
      if (this.hasPassenger && this.mpAssignedDropoff) {
        return { x: this.mpAssignedDropoff.x, z: this.mpAssignedDropoff.z, isDropoff: true };
      }
      return null;
    }
    if (this.hasPassenger) {
      return { x: this.dropoffSpot.x, z: this.dropoffSpot.z, isDropoff: true };
    }
    return { x: this.pickupPos.x, z: this.pickupPos.z, isDropoff: false };
  }

  getActiveRadarTargets(): Array<{ x: number; z: number; isDropoff: boolean }> {
    if (this.multiplayerMode) {
      if (this.hasPassenger && this.mpAssignedDropoff) {
        return [{ x: this.mpAssignedDropoff.x, z: this.mpAssignedDropoff.z, isDropoff: true }];
      }
      const list: Array<{ x: number; z: number; isDropoff: boolean }> = [];
      for (const slot of this.mpPickups) {
        if (!slot.active) continue;
        const spot = FARE_SPOTS[slot.spotIndex];
        if (spot) list.push({ x: spot.x, z: spot.z, isDropoff: false });
      }
      return list;
    }
    const solo = this.getActiveTargetPos();
    return solo ? [solo] : [];
  }

  private spawnNewPickup(playerPos: THREE.Vector3): void {
    const candidates = FARE_SPOTS.filter(
      (s) => Math.hypot(s.x - playerPos.x, s.z - playerPos.z) > 65,
    );
    const pick = candidates[Math.floor(Math.random() * candidates.length)] ?? FARE_SPOTS[0];
    this.pickupPos.set(pick.x, 0, pick.z);
    this.pickupGroups[0].position.copy(this.pickupPos);
    this.pickupGroups[0].visible = true;
    this.pickupGroups[1].visible = false;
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
    this.pickupGroups[0].visible = false;
    this.arrowMat.color.setHex(0x34d399);
    this.arrowMat.emissive.setHex(0x0d7a54);
  }

  updateMultiplayer(
    dt: number,
    player: SikeKarController,
    interactPressed: boolean,
    isRespawning: boolean,
    callbacks: {
      onClaimPickup: (slotId: 0 | 1) => void;
      onCompleteDropoff: () => void;
    },
  ): void {
    this.elapsed += dt;

    for (const slot of this.mpPickups) {
      if (!slot.active) continue;
      const npc = this.pickupGroups[slot.slotId].children[2];
      if (npc) npc.rotation.y = this.elapsed * 1.8;
    }

    if (isRespawning) {
      this.overheadArrow.visible = false;
      if (this.canInteract || this.interactAction !== 'none') {
        this.canInteract = false;
        this.interactAction = 'none';
        this.emitHud();
      }
      return;
    }

    let arrowTarget: { x: number; z: number; isDropoff: boolean } | null = null;
    if (this.hasPassenger && this.mpAssignedDropoff) {
      arrowTarget = {
        x: this.mpAssignedDropoff.x,
        z: this.mpAssignedDropoff.z,
        isDropoff: true,
      };
    } else {
      let bestDist = Infinity;
      for (const slot of this.mpPickups) {
        if (!slot.active) continue;
        const spot = FARE_SPOTS[slot.spotIndex];
        if (!spot) continue;
        const d = Math.hypot(spot.x - player.position.x, spot.z - player.position.z);
        if (d < bestDist) {
          bestDist = d;
          arrowTarget = { x: spot.x, z: spot.z, isDropoff: false };
        }
      }
    }

    if (arrowTarget) {
      this.overheadArrow.visible = true;
      this.overheadArrow.position.set(
        player.position.x,
        player.position.y + 2.55 + Math.sin(this.elapsed * 4) * 0.08,
        player.position.z,
      );
      this.overheadArrow.rotation.y = Math.atan2(
        -(arrowTarget.x - player.position.x),
        -(arrowTarget.z - player.position.z),
      );
      if (arrowTarget.isDropoff) {
        this.arrowMat.color.setHex(0x34d399);
        this.arrowMat.emissive.setHex(0x0d7a54);
      } else {
        this.arrowMat.color.setHex(0xf5b942);
        this.arrowMat.emissive.setHex(0x8a5a00);
      }
    } else {
      this.overheadArrow.visible = false;
    }

    const prevCanInteract = this.canInteract;
    const prevAction = this.interactAction;

    if (!this.hasPassenger) {
      let nearbySlot: 0 | 1 | null = null;
      let bestDist = Infinity;
      for (const slot of this.mpPickups) {
        if (!slot.active) continue;
        const spot = FARE_SPOTS[slot.spotIndex];
        if (!spot) continue;
        const dist = Math.hypot(player.position.x - spot.x, player.position.z - spot.z);
        if (dist < 6.0 && player.position.y < 1.2 && dist < bestDist) {
          bestDist = dist;
          nearbySlot = slot.slotId;
        }
      }

      if (nearbySlot === null) {
        this.mpClaimSentForSlot = null;
      }
      this.canInteract = nearbySlot !== null;
      this.interactAction = nearbySlot !== null ? 'pickup' : 'none';

      if (nearbySlot !== null && interactPressed && this.mpClaimSentForSlot !== nearbySlot) {
        this.mpClaimSentForSlot = nearbySlot;
        callbacks.onClaimPickup(nearbySlot);
      }
    } else if (this.mpAssignedDropoff) {
      const dist = Math.hypot(
        player.position.x - this.mpAssignedDropoff.x,
        player.position.z - this.mpAssignedDropoff.z,
      );
      const inZone = dist < 7.0 && player.position.y < 1.2;
      if (!inZone) {
        this.mpDropoffSent = false;
      }
      this.canInteract = inZone;
      this.interactAction = inZone ? 'dropoff' : 'none';

      if (inZone && interactPressed && !this.mpDropoffSent) {
        this.mpDropoffSent = true;
        callbacks.onCompleteDropoff();
      }
    }

    if (prevCanInteract !== this.canInteract || prevAction !== this.interactAction) {
      this.emitHud();
    }
  }

  update(
    dt: number,
    player: SikeKarController,
    _world: TownWorld,
    interactPressed: boolean,
    onDeliveredBonus: () => void,
    respawning = false,
  ): void {
    this.elapsed += dt;

    if (respawning) {
      this.overheadArrow.visible = false;
      if (this.canInteract || this.interactAction !== 'none') {
        this.canInteract = false;
        this.interactAction = 'none';
        this.emitHud();
      }
      return;
    }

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
      const npc = this.pickupGroups[0].children[2];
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
    const activePickups = this.mpPickups.filter((s) => s.active).length;
    const hud: FareHudState = {
      hasPassenger: this.hasPassenger,
      pickupProgress: this.canInteract ? 1 : 0,
      destinationName: this.multiplayerMode
        ? this.hasPassenger && this.mpAssignedDropoff
          ? this.mpAssignedDropoff.name
          : `Contested Pickups (${activePickups})`
        : this.hasPassenger
          ? this.dropoffSpot.name
          : 'Pickup Waiting',
      faresDone: this.faresCompleted,
      faresRequired: this.requiredFares,
      canInteract: this.canInteract,
      interactAction: this.interactAction,
    };
    this.bus.emit('fareChanged', hud);
  }
}
