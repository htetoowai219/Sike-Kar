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
  pos: THREE.Vector3;
  itemId: ItemId;
  active: boolean;
  respawnTimer: number;
}

interface ActiveSpikeStrip {
  mesh: THREE.Group;
  x: number;
  z: number;
  life: number;
}

interface ActiveBarrel {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
}

interface ActiveFirecracker {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  fuseTimer: number;
}

interface ActivePulseRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

interface ActiveFirecrackerBarrage {
  remaining: number;
  accum: number;
  getPose: () => { x: number; y: number; z: number; yaw: number } | null;
}

const SOLO_ACTIVE_CRATE_COUNT = 8;

export class ItemManager {
  private readonly crates: RoadItemCrate[] = [];
  private readonly spikes: ActiveSpikeStrip[] = [];
  private readonly barrels: ActiveBarrel[] = [];
  private readonly firecrackers: ActiveFirecracker[] = [];
  private readonly pulseRings: ActivePulseRing[] = [];
  private readonly activeBarrages: ActiveFirecrackerBarrage[] = [];

  private equippedItem: ItemId | null = null;
  private ammo = 0;
  private rareSpawnedInSurvival = false;
  private mode: GameMode = 'infinite';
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
    this.buildItemCrates();
  }

  private colorForItem(id: ItemId): number {
    switch (id) {
      case 'spikes':
        return 0xe5a93b;
      case 'barrel':
        return 0xd93829;
      case 'jammer':
        return 0x38bdf8;
      case 'firecrackers':
        return 0xff4938;
    }
  }

  private rollRandomItemId(): ItemId {
    const r = Math.random();
    if (r < 0.08 && !(this.mode === 'survival' && this.rareSpawnedInSurvival)) {
      if (this.mode === 'survival') this.rareSpawnedInSurvival = true;
      return 'firecrackers';
    }
    if (r < 0.42) return 'spikes';
    if (r < 0.74) return 'barrel';
    return 'jammer';
  }

  private buildItemCrates(): void {
    for (let i = 0; i < ITEM_CRATE_SPOTS.length; i++) {
      const [cx, cz] = ITEM_CRATE_SPOTS[i];
      const itemId: ItemId = i === 0 ? 'spikes' : i === 1 ? 'barrel' : i === 2 ? 'jammer' : this.rollRandomItemId();
      const g = new THREE.Group();
      g.position.set(cx, 0, cz);

      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.65, 0),
        new THREE.MeshStandardMaterial({
          color: this.colorForItem(itemId),
          emissive: this.colorForItem(itemId),
          emissiveIntensity: 0.65,
          roughness: 0.25,
        }),
      );
      core.position.y = 1.05;

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.8, 1.05, 18),
        new THREE.MeshBasicMaterial({
          color: 0xffe07d,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.65,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.04;

      g.add(core, ring);
      this.scene.add(g);

      this.crates.push({
        crateId: i,
        group: g,
        pos: new THREE.Vector3(cx, 0, cz),
        itemId,
        active: i < SOLO_ACTIVE_CRATE_COUNT,
        respawnTimer: 0,
      });
    }
  }

  private clearActiveEffects(): void {
    for (const s of this.spikes) this.scene.remove(s.mesh);
    this.spikes.length = 0;
    for (const b of this.barrels) this.scene.remove(b.mesh);
    this.barrels.length = 0;
    for (const f of this.firecrackers) this.scene.remove(f.mesh);
    this.firecrackers.length = 0;
    for (const p of this.pulseRings) this.scene.remove(p.mesh);
    this.pulseRings.length = 0;
    this.activeBarrages.length = 0;
  }

  private applyCrateVisual(crate: RoadItemCrate, itemId: ItemId): void {
    crate.itemId = itemId;
    const core = crate.group.children[0] as THREE.Mesh;
    const mat = core.material as THREE.MeshStandardMaterial;
    const col = this.colorForItem(itemId);
    mat.color.setHex(col);
    mat.emissive.setHex(col);
  }

  reset(mode: GameMode): void {
    this.multiplayerMode = false;
    this.mode = mode;
    this.equippedItem = null;
    this.ammo = 0;
    this.rareSpawnedInSurvival = false;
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

  clearMpInventoryOnWreck(): void {
    this.mpPendingUse = false;
    this.mpClaimSentIds.clear();
    if (this.equippedItem !== null || this.ammo > 0) {
      this.equippedItem = null;
      this.ammo = 0;
      this.emitHud();
    }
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
    getOriginPose: (() => { x: number; y: number; z: number; yaw: number } | null) | null,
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
      onCameraTrauma,
      isLocalOrigin,
      nearLocal,
      getOriginPose ?? (() => ({ x, y, z, yaw })),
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
    onCameraTrauma: (amount: number) => void,
    announcePopup: boolean,
    triggerTrauma: boolean,
    barragePoseFn: () => { x: number; y: number; z: number; yaw: number } | null,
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

        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(3.4, 0.14, 0.55),
          new THREE.MeshStandardMaterial({ color: 0xe5a93b, metalness: 0.6 }),
        );
        g.add(bar);
        const coneGeo = new THREE.ConeGeometry(0.11, 0.34, 4);
        const steelMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9 });
        for (let k = -1.4; k <= 1.4; k += 0.46) {
          const sp = new THREE.Mesh(coneGeo, steelMat);
          sp.position.set(k, 0.18, 0);
          g.add(sp);
        }
        this.scene.add(g);
        this.spikes.push({ mesh: g, x: sx, z: sz, life: 20.0 });
        this.sound.playItemThrow();
        if (announcePopup) {
          this.bus.emit('popup', { text: 'SPIKES DEPLOYED!', tone: 'gold' });
        }
        break;
      }

      case 'barrel': {
        const mesh = new THREE.Mesh(
          new THREE.CylinderGeometry(0.55, 0.55, 1.05, 12),
          new THREE.MeshStandardMaterial({ color: 0xd93829, roughness: 0.45 }),
        );
        mesh.rotation.z = Math.PI / 2;
        const bx = originX - this.tmpFwd.x * 2.0;
        const bz = originZ - this.tmpFwd.z * 2.0;
        const bGroundY = world.getSurfaceHeight(bx, bz, originY);
        const pos = new THREE.Vector3(bx, bGroundY + 0.55, bz);
        mesh.position.copy(pos);
        mesh.castShadow = true;
        this.scene.add(mesh);

        this.barrels.push({
          mesh,
          pos,
          vel: this.tmpFwd.clone().multiplyScalar(-19.5),
          life: 4.5,
        });
        this.sound.playItemThrow();
        break;
      }

      case 'jammer': {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.8, 2.2, 36),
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

        this.sound.playEmpJammer();
        if (triggerTrauma) {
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

      case 'firecrackers': {
        this.activeBarrages.push({
          remaining: 3.2,
          accum: 0,
          getPose: barragePoseFn,
        });
        this.sound.playBoost(true);
        if (announcePopup) {
          this.bus.emit('popup', { text: 'FIRECRACKER BARRAGE!', tone: 'danger' });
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
      onCameraTrauma,
      true,
      true,
      () => ({
        x: player.position.x,
        y: player.position.y,
        z: player.position.z,
        yaw: player.yaw,
      }),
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
      const core = c.group.children[0];
      if (core) {
        core.rotation.y = this.elapsed * 2.4;
        core.position.y = 1.05 + Math.sin(this.elapsed * 3.8) * 0.15;
      }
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
        const core = c.group.children[0];
        if (core) {
          core.rotation.y = this.elapsed * 2.4;
          core.position.y = 1.05 + Math.sin(this.elapsed * 3.8) * 0.15;
        }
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

    // 3. Active Rolling Barrels
    for (let i = this.barrels.length - 1; i >= 0; i--) {
      const b = this.barrels[i];
      b.life -= dt;
      b.pos.x += b.vel.x * dt;
      b.pos.z += b.vel.z * dt;
      b.pos.y = world.getSurfaceHeight(b.pos.x, b.pos.z, b.pos.y) + 0.55;
      world.resolveCircleCollision(b.pos, b.vel, 0.65);
      b.mesh.position.copy(b.pos);
      b.mesh.rotation.x += 14 * dt;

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
        this.scene.remove(b.mesh);
        this.barrels.splice(i, 1);
      }
    }

    // 4. Firecracker Barrages spawning & detonations
    for (let i = this.activeBarrages.length - 1; i >= 0; i--) {
      const barrage = this.activeBarrages[i];
      barrage.remaining -= dt;
      barrage.accum += dt;
      if (barrage.accum >= 0.32) {
        barrage.accum = 0;
        const origin = barrage.getPose();
        if (origin) {
          forwardFromYaw(origin.yaw, this.tmpFwd);
          const fx = origin.x - this.tmpFwd.x * 2.1 + (Math.random() - 0.5) * 1.4;
          const fz = origin.z - this.tmpFwd.z * 2.1 + (Math.random() - 0.5) * 1.4;
          const mesh = new THREE.Mesh(
            new THREE.CylinderGeometry(0.28, 0.28, 0.5, 8),
            new THREE.MeshStandardMaterial({
              color: 0xd93829,
              emissive: 0xff9900,
              emissiveIntensity: 0.9,
            }),
          );
          const fy = world.getSurfaceHeight(fx, fz, origin.y) + 0.25;
          mesh.position.set(fx, fy, fz);
          this.scene.add(mesh);
          this.firecrackers.push({ mesh, x: fx, z: fz, fuseTimer: 0.45 });
        }
      }
      if (barrage.remaining <= 0) {
        this.activeBarrages.splice(i, 1);
      }
    }

    for (let i = this.firecrackers.length - 1; i >= 0; i--) {
      const f = this.firecrackers[i];
      f.fuseTimer -= dt;
      f.mesh.rotation.y += 12 * dt;
      if (f.fuseTimer <= 0) {
        this.fx.spawnImpactBurst(new THREE.Vector3(f.x, 0.5, f.z), 14);
        this.sound.playFirecrackerPop();
        onCameraTrauma(0.16);
        if (!this.multiplayerMode) {
          for (const cop of police.units) {
            if (cop.destroyed) continue;
            if (Math.hypot(cop.pos.x - f.x, cop.pos.z - f.z) < 6.8) {
              police.damageCop(cop, 100, onCameraTrauma);
            }
          }
        }
        this.scene.remove(f.mesh);
        this.firecrackers.splice(i, 1);
      }
    }

    // 5. Jammer EMP expanding rings
    for (let i = this.pulseRings.length - 1; i >= 0; i--) {
      const r = this.pulseRings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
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
