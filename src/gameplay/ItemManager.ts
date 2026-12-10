import * as THREE from 'three';
import {
  EventBus,
  GameMode,
  ITEMS_CATALOG,
  ItemHudState,
  ItemId,
  POLICE_RADIUS,
  SIKE_KAR_RADIUS,
  forwardFromYaw,
} from '../types';
import { ITEM_CRATE_SPOTS, SharedCrateSlot } from '../shared/protocol';
import { TownWorld } from '../world/TownWorld';
import { SikeKarController } from '../physics/SikeKarController';
import { PoliceManager } from '../entities/PoliceManager';
import { EffectsManager } from '../fx/EffectsManager';
import { SoundEngine } from '../audio/SoundEngine';

interface RoadItemCrate {
  crateId: number;
  group: THREE.Group;
  coinGroup: THREE.Group;
  rimMesh: THREE.Mesh;
  frontFace: THREE.Mesh;
  backFace: THREE.Mesh;
  ringMesh: THREE.Mesh;
  spinPhase: number;
  pos: THREE.Vector3;
  itemId: ItemId;
  active: boolean;
  respawnTimer: number;
}

interface CachedCoinMaterials {
  rimMat: THREE.MeshStandardMaterial;
  faceMat: THREE.MeshBasicMaterial;
  ringMat: THREE.MeshBasicMaterial;
}

interface ActiveSpikeStrip {
  mesh: THREE.Group;
  x: number;
  z: number;
  life: number;
}

interface ActiveBarrel {
  group: THREE.Group;
  cylinder: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  vy: number;
  hopCooldown: number;
  radius: number;
  life: number;
}

interface ActivePulseRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

const SOLO_ACTIVE_CRATE_COUNT = 8;

export class ItemManager {
  private readonly crates: RoadItemCrate[] = [];
  private readonly spikes: ActiveSpikeStrip[] = [];
  private readonly barrels: ActiveBarrel[] = [];
  private readonly pulseRings: ActivePulseRing[] = [];
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly coinMaterials = new Map<ItemId, CachedCoinMaterials>();
  private readonly coinRimGeo: THREE.CylinderGeometry;
  private readonly coinFaceGeo = new THREE.CircleGeometry(0.58, 24);
  private readonly groundRingGeo = new THREE.RingGeometry(0.8, 1.08, 24);
  private readonly spikeBarGeo = new THREE.BoxGeometry(3.4, 0.14, 0.55);
  private readonly spikeBarMat = new THREE.MeshStandardMaterial({ color: 0xe5a93b, metalness: 0.6 });
  private readonly spikeConeGeo = new THREE.ConeGeometry(0.11, 0.34, 4);
  private readonly spikeSteelMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9 });
  private readonly barrelBodyGeo = new THREE.CylinderGeometry(0.55, 0.55, 1.35, 14);
  private readonly barrelBodyMat = new THREE.MeshStandardMaterial({ color: 0xd93829, roughness: 0.45 });
  private readonly barrelHoopGeo = new THREE.CylinderGeometry(0.575, 0.575, 0.11, 14);
  private readonly barrelHoopMat = new THREE.MeshStandardMaterial({
    color: 0x262626,
    metalness: 0.75,
    roughness: 0.35,
  });
  private readonly barrelStripeGeo = new THREE.BoxGeometry(1.14, 0.48, 0.18);
  private readonly barrelStripeMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });
  private readonly jammerRingGeo = new THREE.RingGeometry(0.8, 2.2, 36);

  private equippedItem: ItemId | null = null;
  private ammo = 0;
  private elapsed = 0;
  private multiplayerMode = false;
  private readonly mpClaimSentIds = new Set<number>();
  private mpPendingUse = false;

  private readonly tmpFwd = new THREE.Vector3();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly bus: EventBus,
    private readonly fx: EffectsManager,
    private readonly sound: SoundEngine,
  ) {
    this.coinRimGeo = new THREE.CylinderGeometry(0.68, 0.68, 0.14, 24);
    this.coinRimGeo.rotateX(Math.PI / 2);
    this.buildItemCrates();
  }

  private getOrCreateCoinMaterials(itemId: ItemId): CachedCoinMaterials {
    const existing = this.coinMaterials.get(itemId);
    if (existing) return existing;

    const col = this.colorForItem(itemId);
    const tex = this.textureLoader.load(ITEMS_CATALOG[itemId].icon);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;

    const cached: CachedCoinMaterials = {
      rimMat: new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 0.42,
        metalness: 0.55,
        roughness: 0.28,
      }),
      faceMat: new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.08,
      }),
      ringMat: new THREE.MeshBasicMaterial({
        color: col,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.62,
      }),
    };
    this.coinMaterials.set(itemId, cached);
    return cached;
  }

  private colorForItem(id: ItemId): number {
    switch (id) {
      case 'spikes':
        return 0xe5a93b;
      case 'barrel':
        return 0xd93829;
      case 'jammer':
        return 0x38bdf8;
      case 'rocket':
        return 0xff6b2b;
    }
  }

  private rollRandomItemId(): ItemId {
    const r = Math.random();
    if (r < 0.14) return 'rocket';
    if (r < 0.45) return 'spikes';
    if (r < 0.76) return 'barrel';
    return 'jammer';
  }

  private buildItemCrates(): void {
    for (let i = 0; i < ITEM_CRATE_SPOTS.length; i++) {
      const [cx, cz] = ITEM_CRATE_SPOTS[i];
      const itemId: ItemId = i === 0 ? 'spikes' : i === 1 ? 'barrel' : i === 2 ? 'jammer' : this.rollRandomItemId();
      const mats = this.getOrCreateCoinMaterials(itemId);

      const g = new THREE.Group();
      g.position.set(cx, 0, cz);

      const coinGroup = new THREE.Group();
      coinGroup.position.y = 1.08;

      const rimMesh = new THREE.Mesh(this.coinRimGeo, mats.rimMat);
      const frontFace = new THREE.Mesh(this.coinFaceGeo, mats.faceMat);
      frontFace.position.z = 0.075;
      const backFace = new THREE.Mesh(this.coinFaceGeo, mats.faceMat);
      backFace.position.z = -0.075;
      backFace.rotation.y = Math.PI;
      coinGroup.add(rimMesh, frontFace, backFace);

      const ringMesh = new THREE.Mesh(this.groundRingGeo, mats.ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.04;

      g.add(coinGroup, ringMesh);
      const initialActive = i < SOLO_ACTIVE_CRATE_COUNT;
      g.visible = initialActive;
      this.scene.add(g);

      this.crates.push({
        crateId: i,
        group: g,
        coinGroup,
        rimMesh,
        frontFace,
        backFace,
        ringMesh,
        spinPhase: i * 0.7,
        pos: new THREE.Vector3(cx, 0, cz),
        itemId,
        active: initialActive,
        respawnTimer: 0,
      });
    }
  }

  private clearActiveEffects(): void {
    for (const s of this.spikes) this.scene.remove(s.mesh);
    this.spikes.length = 0;
    for (const b of this.barrels) this.scene.remove(b.group);
    this.barrels.length = 0;
    for (const p of this.pulseRings) {
      this.scene.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
    }
    this.pulseRings.length = 0;
  }

  getActiveCrateMarkers(): { x: number; z: number; itemId: ItemId }[] {
    const out: { x: number; z: number; itemId: ItemId }[] = [];
    for (const c of this.crates) {
      if (!c.active) continue;
      out.push({ x: c.pos.x, z: c.pos.z, itemId: c.itemId });
    }
    return out;
  }

  private applyCrateVisual(crate: RoadItemCrate, itemId: ItemId): void {
    crate.itemId = itemId;
    const mats = this.getOrCreateCoinMaterials(itemId);
    crate.rimMesh.material = mats.rimMat;
    crate.frontFace.material = mats.faceMat;
    crate.backFace.material = mats.faceMat;
    crate.ringMesh.material = mats.ringMat;
  }

  reset(_mode: GameMode): void {
    this.multiplayerMode = false;
    this.equippedItem = null;
    this.ammo = 0;
    this.mpClaimSentIds.clear();
    this.mpPendingUse = false;
    this.clearActiveEffects();

    for (let i = 0; i < this.crates.length; i++) {
      const c = this.crates[i];
      const [cx, cz] = ITEM_CRATE_SPOTS[i];
      c.pos.set(cx, 0, cz);
      c.group.position.copy(c.pos);
      const itemId: ItemId =
        i === 0 ? 'spikes' : i === 1 ? 'barrel' : i === 2 ? 'jammer' : this.rollRandomItemId();
      this.applyCrateVisual(c, itemId);
      const enabledInSolo = i < SOLO_ACTIVE_CRATE_COUNT;
      c.active = enabledInSolo;
      c.respawnTimer = 0;
      c.group.visible = enabledInSolo;
    }
    this.emitHud();
  }

  resetMultiplayer(crates: SharedCrateSlot[]): void {
    this.multiplayerMode = true;
    this.equippedItem = null;
    this.ammo = 0;
    this.mpClaimSentIds.clear();
    this.mpPendingUse = false;
    this.clearActiveEffects();
    this.syncSharedCrates(crates);
    this.emitHud();
  }

  syncSharedCrates(crates: SharedCrateSlot[]): void {
    for (const entry of crates) {
      const c = this.crates[entry.crateId];
      if (!c) continue;
      if (c.active !== entry.active) {
        this.mpClaimSentIds.delete(entry.crateId);
      }
      c.pos.set(entry.x, 0, entry.z);
      c.group.position.copy(c.pos);
      this.applyCrateVisual(c, entry.itemId);
      c.active = entry.active;
      c.group.visible = entry.active;
    }
  }

  setMpInventory(itemId: ItemId | null, ammo: number, announce: boolean): void {
    this.equippedItem = ammo > 0 ? itemId : null;
    this.ammo = Math.max(0, ammo);
    this.mpPendingUse = false;
    if (announce && this.equippedItem) {
      this.sound.playPickup();
      this.bus.emit('popup', {
        text: `${ITEMS_CATALOG[this.equippedItem].name.toUpperCase()} ×${this.ammo}`,
        tone: 'gold',
      });
    }
    this.emitHud();
  }

  clearMpPendingUse(): void {
    this.mpPendingUse = false;
    this.mpClaimSentIds.clear();
  }

  setCratesVisible(visible: boolean): void {
    for (let i = 0; i < this.crates.length; i++) {
      const c = this.crates[i];
      const show = visible && (this.multiplayerMode || i < SOLO_ACTIVE_CRATE_COUNT);
      c.active = show;
      c.group.visible = show;
    }
  }

  tryUseEquippedItemMp(
    player: SikeKarController,
    world: TownWorld,
    onSendUseItem: (x: number, y: number, z: number, yaw: number) => void,
  ): void {
    if (!this.equippedItem || this.ammo <= 0 || this.mpPendingUse) return;

    if (this.equippedItem === 'spikes') {
      const groundY = world.getSurfaceHeight(player.position.x, player.position.z, player.position.y);
      if (player.isAirborne || player.position.y - groundY > 0.35) {
        this.bus.emit('popup', { text: 'LAND TO DROP SPIKES!', tone: 'gold' });
        return;
      }
    }

    this.mpPendingUse = true;
    onSendUseItem(player.position.x, player.position.y, player.position.z, player.yaw);
  }

  spawnRemoteItemFx(
    itemId: ItemId,
    x: number,
    y: number,
    z: number,
    yaw: number,
    world: TownWorld,
    player: SikeKarController,
    onCameraTrauma: (amount: number) => void,
    isLocalOrigin: boolean,
  ): void {
    const nearLocal =
      isLocalOrigin || Math.hypot(x - player.position.x, z - player.position.z) <= 28;
    this.spawnItemDeployment(
      itemId,
      x,
      y,
      z,
      yaw,
      world,
      null,
      isLocalOrigin ? player : null,
      onCameraTrauma,
      isLocalOrigin,
      nearLocal,
    );
  }

  private spawnItemDeployment(
    item: ItemId,
    originX: number,
    originY: number,
    originZ: number,
    originYaw: number,
    world: TownWorld,
    police: PoliceManager | null,
    localPlayer: SikeKarController | null,
    onCameraTrauma: (amount: number) => void,
    announcePopup: boolean,
    triggerTrauma: boolean,
  ): void {
    forwardFromYaw(originYaw, this.tmpFwd);

    switch (item) {
      case 'spikes': {
        const g = new THREE.Group();
        const sx = originX - this.tmpFwd.x * 2.1;
        const sz = originZ - this.tmpFwd.z * 2.1;
        const spikeGroundY = world.getSurfaceHeight(sx, sz, originY);
        g.position.set(sx, spikeGroundY + 0.06, sz);
        g.rotation.y = originYaw;

        const bar = new THREE.Mesh(this.spikeBarGeo, this.spikeBarMat);
        g.add(bar);
        for (let k = -1.4; k <= 1.4; k += 0.46) {
          const sp = new THREE.Mesh(this.spikeConeGeo, this.spikeSteelMat);
          sp.position.set(k, 0.18, 0);
          g.add(sp);
        }
        this.scene.add(g);
        this.spikes.push({ mesh: g, x: sx, z: sz, life: 20.0 });
        if (triggerTrauma) {
          this.sound.playItemThrow();
        }
        if (announcePopup) {
          this.bus.emit('popup', { text: 'SPIKES DEPLOYED!', tone: 'gold' });
        }
        break;
      }

      case 'barrel': {
        const radius = 0.55;
        const barrelGroup = new THREE.Group();
        const cylinder = new THREE.Mesh(this.barrelBodyGeo, this.barrelBodyMat);
        cylinder.rotation.z = Math.PI / 2;
        cylinder.castShadow = true;

        // Steel hoops & dark hazard ribs so rolling rotation is clearly readable
        for (const offset of [-0.42, 0.42]) {
          const hoop = new THREE.Mesh(this.barrelHoopGeo, this.barrelHoopMat);
          hoop.position.y = offset;
          cylinder.add(hoop);
        }
        const stripe = new THREE.Mesh(this.barrelStripeGeo, this.barrelStripeMat);
        cylinder.add(stripe);

        barrelGroup.add(cylinder);

        const bx = originX - this.tmpFwd.x * 2.0;
        const bz = originZ - this.tmpFwd.z * 2.0;
        const bGroundY = world.getSurfaceHeight(bx, bz, originY);
        const pos = new THREE.Vector3(bx, bGroundY + 0.85, bz);
        const vel = this.tmpFwd.clone().multiplyScalar(-19.5);
        barrelGroup.position.copy(pos);
        barrelGroup.rotation.y = Math.atan2(vel.x, vel.z);
        this.scene.add(barrelGroup);

        this.barrels.push({
          group: barrelGroup,
          cylinder,
          pos,
          vel,
          vy: 2.6,
          hopCooldown: 0.28 + Math.random() * 0.3,
          radius,
          life: 4.5,
        });
        if (triggerTrauma) {
          this.sound.playItemThrow();
        }
        break;
      }

      case 'jammer': {
        const ring = new THREE.Mesh(
          this.jammerRingGeo,
          new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.85,
          }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(originX, originY + 0.15, originZ);
        this.scene.add(ring);
        this.pulseRings.push({ mesh: ring, life: 0.45, maxLife: 0.45 });

        if (triggerTrauma) {
          this.sound.playEmpJammer();
          onCameraTrauma(0.32);
        }

        if (police) {
          let hits = 0;
          for (const cop of police.units) {
            if (cop.destroyed) continue;
            if (Math.hypot(cop.pos.x - originX, cop.pos.z - originZ) <= 24.0) {
              cop.stunTimer = Math.max(cop.stunTimer, 4.5);
              cop.speed *= 0.2;
              police.damageCop(cop, 35, onCameraTrauma);
              hits += 1;
            }
          }
          if (announcePopup) {
            this.bus.emit('popup', {
              text: hits > 0 ? `JAMMER HIT ${hits} COPS!` : 'EMP JAMMER FIRED!',
              tone: 'gold',
            });
          }
        } else if (announcePopup) {
          this.bus.emit('popup', { text: 'EMP JAMMER FIRED!', tone: 'gold' });
        }
        break;
      }

      case 'rocket': {
        if (localPlayer) {
          localPlayer.activateRocket(5.0);
          this.fx.spawnBoostBurst(localPlayer.position, true);
          this.sound.playBoost(true);
          if (triggerTrauma) {
            onCameraTrauma(0.28);
          }
          if (announcePopup) {
            this.bus.emit('popup', { text: 'ROCKET BOOST! NO BRAKES!', tone: 'gold' });
          }
        } else {
          this.fx.spawnBoostBurst(new THREE.Vector3(originX, originY + 0.5, originZ), true);
          if (triggerTrauma) {
            this.sound.playBoost(true);
          }
        }
        break;
      }
    }
  }

  tryUseEquippedItem(
    player: SikeKarController,
    police: PoliceManager,
    world: TownWorld,
    onCameraTrauma: (amount: number) => void,
  ): void {
    if (!this.equippedItem || this.ammo <= 0) return;

    const item = this.equippedItem;
    if (item === 'spikes') {
      const groundY = world.getSurfaceHeight(player.position.x, player.position.z, player.position.y);
      if (player.isAirborne || player.position.y - groundY > 0.35) {
        this.bus.emit('popup', { text: 'LAND TO DROP SPIKES!', tone: 'gold' });
        return;
      }
    }

    this.ammo -= 1;
    this.spawnItemDeployment(
      item,
      player.position.x,
      player.position.y,
      player.position.z,
      player.yaw,
      world,
      police,
      player,
      onCameraTrauma,
      true,
      true,
    );

    if (this.ammo <= 0) {
      this.equippedItem = null;
      this.ammo = 0;
    }
    this.emitHud();
  }

  updateMultiplayer(
    dt: number,
    player: SikeKarController,
    police: PoliceManager,
    world: TownWorld,
    onCameraTrauma: (amount: number) => void,
    isRespawning: boolean,
    onClaimCrate: (crateId: number) => void,
  ): void {
    this.elapsed += dt;

    for (const c of this.crates) {
      if (!c.active) continue;
      c.coinGroup.rotation.y = this.elapsed * 1.15 + c.spinPhase;
      c.coinGroup.position.y = 1.08 + Math.sin(this.elapsed * 2.6 + c.spinPhase) * 0.14;
      if (isRespawning) continue;

      const inRange =
        Math.abs(player.position.y - c.pos.y) < 1.8 &&
        Math.hypot(player.position.x - c.pos.x, player.position.z - c.pos.z) <
          SIKE_KAR_RADIUS + 1.2;
      if (!inRange) {
        this.mpClaimSentIds.delete(c.crateId);
      } else if (!this.mpClaimSentIds.has(c.crateId)) {
        this.mpClaimSentIds.add(c.crateId);
        onClaimCrate(c.crateId);
      }
    }

    this.stepActiveEffects(dt, police, world, onCameraTrauma);
  }

  update(
    dt: number,
    player: SikeKarController,
    police: PoliceManager,
    world: TownWorld,
    onCameraTrauma: (amount: number) => void,
  ): void {
    this.elapsed += dt;

    // 1. Update & pickup Road Item Crates (first 8 active in Solo mode)
    for (let i = 0; i < this.crates.length; i++) {
      if (i >= SOLO_ACTIVE_CRATE_COUNT) continue;
      const c = this.crates[i];
      if (c.active) {
        c.coinGroup.rotation.y = this.elapsed * 1.15 + c.spinPhase;
        c.coinGroup.position.y = 1.08 + Math.sin(this.elapsed * 2.6 + c.spinPhase) * 0.14;
        if (
          Math.abs(player.position.y - c.pos.y) < 1.8 &&
          Math.hypot(player.position.x - c.pos.x, player.position.z - c.pos.z) <
            SIKE_KAR_RADIUS + 1.2
        ) {
          this.equippedItem = c.itemId;
          this.ammo = ITEMS_CATALOG[c.itemId].maxAmmo;
          c.active = false;
          c.group.visible = false;
          c.respawnTimer = 18.0;
          this.sound.playPickup();
          this.bus.emit('popup', {
            text: `${ITEMS_CATALOG[c.itemId].name.toUpperCase()} ×${this.ammo}`,
            tone: 'gold',
          });
          this.emitHud();
        }
      } else {
        c.respawnTimer -= dt;
        if (c.respawnTimer <= 0) {
          const spot = ITEM_CRATE_SPOTS[Math.floor(Math.random() * ITEM_CRATE_SPOTS.length)];
          c.pos.set(spot[0], 0, spot[1]);
          c.group.position.copy(c.pos);
          this.applyCrateVisual(c, this.rollRandomItemId());
          c.active = true;
          c.group.visible = true;
        }
      }
    }

    this.stepActiveEffects(dt, police, world, onCameraTrauma);
  }

  private stepActiveEffects(
    dt: number,
    police: PoliceManager,
    world: TownWorld,
    onCameraTrauma: (amount: number) => void,
  ): void {
    // 2. Active Spike Strips
    for (let i = this.spikes.length - 1; i >= 0; i--) {
      const s = this.spikes[i];
      s.life -= dt;
      let triggered = false;
      for (const cop of police.units) {
        if (cop.destroyed) continue;
        if (Math.hypot(cop.pos.x - s.x, cop.pos.z - s.z) < POLICE_RADIUS + 1.5) {
          if (!this.multiplayerMode) {
            police.damageCop(cop, 100, onCameraTrauma);
          }
          triggered = true;
          break;
        }
      }
      if (triggered || s.life <= 0) {
        this.scene.remove(s.mesh);
        this.spikes.splice(i, 1);
      }
    }

    // 3. Active Rolling Barrels (horizontal rolling + gravity bounce + small road hops)
    for (let i = this.barrels.length - 1; i >= 0; i--) {
      const b = this.barrels[i];
      b.life -= dt;
      b.pos.x += b.vel.x * dt;
      b.pos.z += b.vel.z * dt;
      world.resolveCircleCollision(b.pos, b.vel, 0.65);

      const groundY = world.getSurfaceHeight(b.pos.x, b.pos.z, b.pos.y);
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

      const horizSpeed = Math.hypot(b.vel.x, b.vel.z);
      b.group.position.copy(b.pos);
      if (horizSpeed > 0.1) {
        b.group.rotation.y = Math.atan2(b.vel.x, b.vel.z);
      }
      b.cylinder.rotation.x += (horizSpeed / b.radius) * dt;

      let hitCop = false;
      for (const cop of police.units) {
        if (cop.destroyed) continue;
        if (Math.hypot(cop.pos.x - b.pos.x, cop.pos.z - b.pos.z) < POLICE_RADIUS + 0.95) {
          if (!this.multiplayerMode) {
            cop.stunTimer = Math.max(cop.stunTimer, 1.8);
            cop.speed *= 0.25;
            police.damageCop(cop, 60, onCameraTrauma);
          }
          this.fx.spawnImpactBurst(b.pos, 16);
          hitCop = true;
          break;
        }
      }
      if (hitCop || b.life <= 0) {
        this.scene.remove(b.group);
        this.barrels.splice(i, 1);
      }
    }

    // 4. Jammer EMP expanding rings
    for (let i = this.pulseRings.length - 1; i >= 0; i--) {
      const r = this.pulseRings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        this.pulseRings.splice(i, 1);
      } else {
        const prog = 1 - r.life / r.maxLife;
        r.mesh.scale.setScalar(1 + prog * 14);
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - prog) * 0.85;
      }
    }
  }

  private emitHud(): void {
    const meta = this.equippedItem ? ITEMS_CATALOG[this.equippedItem] : null;
    const state: ItemHudState = {
      itemId: this.equippedItem,
      icon: meta ? meta.icon : '/assets/items/spikes.webp',
      name: meta ? meta.name : 'Empty',
      ammo: this.ammo,
      maxAmmo: meta ? meta.maxAmmo : 0,
    };
    this.bus.emit('itemChanged', state);
  }
}
