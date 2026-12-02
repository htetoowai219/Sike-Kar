import * as THREE from 'three';
import { AABB, RoadNode, WORLD_HALF_SIZE } from '../types';

export interface KnockableProp {
  mesh: THREE.Object3D;
  homePos: THREE.Vector3;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  radius: number;
  knocked: boolean;
  resetTimer: number;
}

export interface TeaPickup {
  group: THREE.Group;
  pos: THREE.Vector3;
  active: boolean;
  respawnTimer: number;
}

export interface AlleyMarker {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

export interface CollisionResult {
  collided: boolean;
  impactSpeed: number;
  normalX: number;
  normalZ: number;
}

const AVENUE_COORDS = [-96, -48, 0, 48, 96];
const AVENUE_HALF_WIDTH = 7.0;
const PAGODA_COLLISION_RADIUS = 14.2;

function createAsphaltTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#313338';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 1800; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 42 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgb(${v},${v},${v + 3})`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(42, 42);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFacadeTexture(baseHex: string, shutterHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);

  // Subtle horizontal plaster molding bands
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(0, 42, 128, 4);
  ctx.fillRect(0, 86, 128, 4);

  // Colonial shuttered windows
  for (let row = 0; row < 2; row++) {
    const wy = 12 + row * 44;
    for (let col = 0; col < 3; col++) {
      const wx = 14 + col * 38;
      ctx.fillStyle = '#242933';
      ctx.fillRect(wx, wy, 20, 26);
      ctx.fillStyle = shutterHex;
      ctx.fillRect(wx - 4, wy, 5, 26);
      ctx.fillRect(wx + 19, wy, 5, 26);
    }
  }

  // Ground floor shopfront
  ctx.fillStyle = 'rgba(20, 14, 10, 0.25)';
  ctx.fillRect(10, 94, 108, 34);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class TownWorld {
  readonly group = new THREE.Group();
  readonly colliders: AABB[] = [];
  readonly props: KnockableProp[] = [];
  readonly pickups: TeaPickup[] = [];
  readonly roadNodes: RoadNode[] = [];
  readonly alleyLines: AlleyMarker[] = [];

  private pickupPositions: THREE.Vector3[] = [
    new THREE.Vector3(-48, 0, -48),
    new THREE.Vector3(48, 0, -48),
    new THREE.Vector3(-48, 0, 48),
    new THREE.Vector3(48, 0, 48),
    new THREE.Vector3(0, 0, -96),
    new THREE.Vector3(96, 0, 0),
    new THREE.Vector3(-96, 0, 0),
    new THREE.Vector3(0, 0, 96),
  ];

  private sharedPropMatWood = new THREE.MeshStandardMaterial({ color: 0x9b6636, roughness: 0.78 });
  private sharedPropMatRed = new THREE.MeshStandardMaterial({ color: 0xd93829, roughness: 0.5 });
  private sharedPropMatBlue = new THREE.MeshStandardMaterial({ color: 0x2c6fb8, roughness: 0.5 });
  private sharedPropMatBamboo = new THREE.MeshStandardMaterial({ color: 0xd6b46b, roughness: 0.85 });

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    this.buildGroundAndRoads();
    this.buildGoldenPagoda();
    this.buildCityBlocks();
    this.buildOuterPerimeter();
    this.buildRoadGraph();
    this.buildKnockableProps();
    this.buildPickups();
  }

  private buildGroundAndRoads(): void {
    // Base asphalt ground
    const groundGeo = new THREE.PlaneGeometry(310, 310);
    const groundMat = new THREE.MeshStandardMaterial({
      map: createAsphaltTexture(),
      roughness: 0.92,
      metalness: 0.04,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.group.add(ground);

    // Road center dashed markings along main avenues
    const lineMat = new THREE.MeshStandardMaterial({
      color: 0xf2c96b,
      roughness: 0.6,
    });
    const dashGeo = new THREE.PlaneGeometry(0.32, 4.2);

    for (const coord of AVENUE_COORDS) {
      for (let t = -124; t <= 124; t += 10) {
        // Skip central roundabout plaza
        if (Math.hypot(coord, t) < 31) continue;
        const dashZ = new THREE.Mesh(dashGeo, lineMat);
        dashZ.rotation.x = -Math.PI / 2;
        dashZ.position.set(coord, 0.015, t);
        dashZ.receiveShadow = true;
        this.group.add(dashZ);

        if (Math.hypot(t, coord) >= 31) {
          const dashX = new THREE.Mesh(dashGeo, lineMat);
          dashX.rotation.x = -Math.PI / 2;
          dashX.rotation.z = Math.PI / 2;
          dashX.position.set(t, 0.015, coord);
          dashX.receiveShadow = true;
          this.group.add(dashX);
        }
      }
    }

    // Ring road painted circle around Golden Pagoda
    const ringLine = new THREE.Mesh(
      new THREE.RingGeometry(21.8, 22.25, 48),
      new THREE.MeshStandardMaterial({ color: 0xf5d478, roughness: 0.7, side: THREE.DoubleSide }),
    );
    ringLine.rotation.x = -Math.PI / 2;
    ringLine.position.y = 0.018;
    this.group.add(ringLine);
  }

  private buildGoldenPagoda(): void {
    const pagoda = new THREE.Group();
    this.group.add(pagoda);

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xdccbb2, roughness: 0.75 });
    const lawnMat = new THREE.MeshStandardMaterial({ color: 0x3f7a44, roughness: 0.9 });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf7c53b,
      roughness: 0.22,
      metalness: 0.85,
      emissive: 0x3b2400,
      emissiveIntensity: 0.25,
    });

    // Roundabout curb & garden ring
    const curb = new THREE.Mesh(new THREE.CylinderGeometry(14.3, 14.6, 0.42, 32), stoneMat);
    curb.position.y = 0.21;
    curb.receiveShadow = true;
    curb.castShadow = true;
    pagoda.add(curb);

    const lawn = new THREE.Mesh(new THREE.CylinderGeometry(13.6, 13.6, 0.45, 32), lawnMat);
    lawn.position.y = 0.23;
    lawn.receiveShadow = true;
    pagoda.add(lawn);

    // Stepped octagonal plinth
    const base1 = new THREE.Mesh(new THREE.CylinderGeometry(9.2, 10.2, 1.8, 8), stoneMat);
    base1.position.y = 1.2;
    base1.castShadow = true;
    base1.receiveShadow = true;
    pagoda.add(base1);

    const base2 = new THREE.Mesh(new THREE.CylinderGeometry(7.0, 8.0, 1.8, 8), goldMat);
    base2.position.y = 3.0;
    base2.castShadow = true;
    pagoda.add(base2);

    const base3 = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 6.2, 1.6, 16), goldMat);
    base3.position.y = 4.6;
    base3.castShadow = true;
    pagoda.add(base3);

    // Bell-shaped Zedi dome + ringed spire + Hti umbrella
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 4.9, 6.5, 24), goldMat);
    bell.position.y = 8.6;
    bell.castShadow = true;
    pagoda.add(bell);

    const spire = new THREE.Mesh(new THREE.ConeGeometry(2.5, 9.2, 24), goldMat);
    spire.position.y = 16.4;
    spire.castShadow = true;
    pagoda.add(spire);

    const hti = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.2, 1.4, 12), goldMat);
    hti.position.y = 21.4;
    pagoda.add(hti);

    // Warm golden uplight on the stupa
    const pagodaGlow = new THREE.PointLight(0xffcf6b, 40, 42, 1.5);
    pagodaGlow.position.set(0, 10, 0);
    pagoda.add(pagodaGlow);
  }

  private buildCityBlocks(): void {
    const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x9b9284, roughness: 0.88 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x733a2e, roughness: 0.78 });
    const awningMatRed = new THREE.MeshStandardMaterial({ color: 0xc23c30, roughness: 0.65 });
    const awningMatTeal = new THREE.MeshStandardMaterial({ color: 0x26756b, roughness: 0.65 });

    const palette = [
      { wall: '#e8c488', shutter: '#2f5d50' }, // Ochre + Jade shutters
      { wall: '#d98a6c', shutter: '#264653' }, // Terracotta + Deep Teal
      { wall: '#b8d8c0', shutter: '#6e342b' }, // Colonial Mint + Mahogany
      { wall: '#ebd9c5', shutter: '#2b4f78' }, // Cream + Cobalt
      { wall: '#9fc5d6', shutter: '#853c2e' }, // Sky pastel + Brick
    ];
    const facadeMats = palette.map(
      (p) =>
        new THREE.MeshStandardMaterial({
          map: createFacadeTexture(p.wall, p.shutter),
          roughness: 0.78,
        }),
    );

    const spans: [number, number][] = [
      [-134, -103],
      [-89, -55],
      [-41, -7],
      [7, 41],
      [55, 89],
      [103, 134],
    ];

    let colorIdx = 0;

    for (let ix = 0; ix < spans.length; ix++) {
      for (let iz = 0; iz < spans.length; iz++) {
        const [x0, x1] = spans[ix];
        const [z0, z1] = spans[iz];
        const cx = (x0 + x1) * 0.5;
        const cz = (z0 + z1) * 0.5;

        // Carve out central roundabout plaza (4 inner quadrants have center at (±24, ±24), hypot = 33.94)
        if (Math.hypot(cx, cz) < 36) {
          // Only keep outer corner slices [22..40] / [-40..-22] so the 28m ring road is completely open
          const outerX = cx > 0 ? 31 : -31;
          const outerZ = cz > 0 ? 31 : -31;
          this.addShophouseCluster(
            outerX - 9,
            outerX + 9,
            outerZ - 9,
            outerZ + 9,
            facadeMats[colorIdx++ % facadeMats.length],
            sidewalkMat,
            roofMat,
            colorIdx % 2 === 0 ? awningMatRed : awningMatTeal,
          );
          continue;
        }

        // Split selected inner city blocks with Narrow Sike-Kar Shortcut Alleys (width = 5.2m)
        const isInnerBlock = ix >= 1 && ix <= 4 && iz >= 1 && iz <= 4;
        if (isInnerBlock && (ix + iz) % 2 === 0) {
          const alleyWidth = 5.2;
          const splitAlongX = ix % 2 === 1;
          if (splitAlongX) {
            const alleyZ = cz;
            this.alleyLines.push({ x1: x0, z1: alleyZ, x2: x1, z2: alleyZ });
            this.addAlleyArch(x0 + 1.5, alleyZ, true);
            this.addAlleyArch(x1 - 1.5, alleyZ, true);

            this.addShophouseCluster(
              x0,
              x1,
              z0,
              alleyZ - alleyWidth * 0.5,
              facadeMats[colorIdx++ % facadeMats.length],
              sidewalkMat,
              roofMat,
              awningMatRed,
            );
            this.addShophouseCluster(
              x0,
              x1,
              alleyZ + alleyWidth * 0.5,
              z1,
              facadeMats[colorIdx++ % facadeMats.length],
              sidewalkMat,
              roofMat,
              awningMatTeal,
            );
          } else {
            const alleyX = cx;
            this.alleyLines.push({ x1: alleyX, z1: z0, x2: alleyX, z2: z1 });
            this.addAlleyArch(alleyX, z0 + 1.5, false);
            this.addAlleyArch(alleyX, z1 - 1.5, false);

            this.addShophouseCluster(
              x0,
              alleyX - alleyWidth * 0.5,
              z0,
              z1,
              facadeMats[colorIdx++ % facadeMats.length],
              sidewalkMat,
              roofMat,
              awningMatTeal,
            );
            this.addShophouseCluster(
              alleyX + alleyWidth * 0.5,
              x1,
              z0,
              z1,
              facadeMats[colorIdx++ % facadeMats.length],
              sidewalkMat,
              roofMat,
              awningMatRed,
            );
          }
        } else {
          this.addShophouseCluster(
            x0,
            x1,
            z0,
            z1,
            facadeMats[colorIdx++ % facadeMats.length],
            sidewalkMat,
            roofMat,
            colorIdx % 2 === 0 ? awningMatRed : awningMatTeal,
          );
        }

        // Add tropical palms / tea shop umbrellas near corners
        if ((ix + iz) % 2 === 1) {
          this.addPalmTree(x0 - 1.6, z0 - 1.6);
        } else {
          this.addTeaShopCorner(x1 + 1.8, z1 + 1.8);
        }
      }
    }
  }

  private addShophouseCluster(
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    wallMat: THREE.Material,
    sidewalkMat: THREE.Material,
    roofMat: THREE.Material,
    awningMat: THREE.Material,
  ): void {
    const w = x1 - x0;
    const d = z1 - z0;
    if (w < 4 || d < 4) return;
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;

    // Raised concrete sidewalk pad
    const pad = new THREE.Mesh(new THREE.BoxGeometry(w, 0.22, d), sidewalkMat);
    pad.position.set(cx, 0.11, cz);
    pad.receiveShadow = true;
    this.group.add(pad);

    // Building core inset slightly from sidewalk edge
    const bw = w - 2.2;
    const bd = d - 2.2;
    const bh = 7.5 + ((Math.abs(Math.round(cx + cz)) * 7) % 6);
    const bldg = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), wallMat);
    bldg.position.set(cx, 0.22 + bh * 0.5, cz);
    bldg.castShadow = true;
    bldg.receiveShadow = true;
    this.group.add(bldg);

    // Slanted terracotta roof cap
    const roof = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.5, 0.55, bd + 0.5), roofMat);
    roof.position.set(cx, 0.22 + bh + 0.27, cz);
    roof.castShadow = true;
    this.group.add(roof);

    // Shopfront awning overhang
    const awning = new THREE.Mesh(new THREE.BoxGeometry(bw + 1.1, 0.18, bd + 1.1), awningMat);
    awning.position.set(cx, 3.1, cz);
    awning.castShadow = true;
    this.group.add(awning);

    // Register solid AABB collider matching building footprint
    this.colliders.push({
      minX: cx - bw * 0.5,
      maxX: cx + bw * 0.5,
      minZ: cz - bd * 0.5,
      maxZ: cz + bd * 0.5,
      height: bh,
      kind: 'building',
    });
  }

  private addAlleyArch(x: number, z: number, facesX: boolean): void {
    const arch = new THREE.Group();
    arch.position.set(x, 0, z);
    if (facesX) {
      arch.rotation.y = Math.PI / 2;
    }

    const postMat = new THREE.MeshStandardMaterial({ color: 0x6e3b1e, roughness: 0.7 });
    const bannerMat = new THREE.MeshStandardMaterial({
      color: 0xf5b942,
      emissive: 0x704200,
      emissiveIntensity: 0.4,
    });
    const lanternMat = new THREE.MeshStandardMaterial({
      color: 0xff4938,
      emissive: 0xff4938,
      emissiveIntensity: 0.9,
    });

    const postGeo = new THREE.CylinderGeometry(0.11, 0.13, 3.8, 8);
    const postL = new THREE.Mesh(postGeo, postMat);
    postL.position.set(-2.35, 1.9, 0);
    const postR = new THREE.Mesh(postGeo, postMat);
    postR.position.set(2.35, 1.9, 0);
    const cross = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.32, 0.26), bannerMat);
    cross.position.set(0, 3.7, 0);
    arch.add(postL, postR, cross);

    for (let lx = -1.6; lx <= 1.6; lx += 0.8) {
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), lanternMat);
      lantern.position.set(lx, 3.35, 0);
      arch.add(lantern);
    }

    this.group.add(arch);
  }

  private addPalmTree(x: number, z: number): void {
    const tree = new THREE.Group();
    tree.position.set(x, 0, z);
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.28, 5.2, 8),
      this.sharedPropMatWood,
    );
    trunk.position.y = 2.6;
    trunk.castShadow = true;
    tree.add(trunk);

    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3a8b48, roughness: 0.7 });
    for (let i = 0; i < 6; i++) {
      const frond = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.08, 2.2), leafMat);
      const ang = (i / 6) * Math.PI * 2;
      frond.position.set(Math.sin(ang) * 0.9, 5.1, Math.cos(ang) * 0.9);
      frond.rotation.y = ang;
      frond.rotation.x = 0.35;
      frond.castShadow = true;
      tree.add(frond);
    }
    this.group.add(tree);
  }

  private addTeaShopCorner(x: number, z: number): void {
    const parasol = new THREE.Group();
    parasol.position.set(x, 0, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6), this.sharedPropMatWood);
    pole.position.y = 1.2;
    const canopy = new THREE.Mesh(
      new THREE.ConeGeometry(1.4, 0.55, 8),
      Math.abs(Math.round(x)) % 2 === 0 ? this.sharedPropMatRed : this.sharedPropMatBlue,
    );
    canopy.position.y = 2.45;
    canopy.castShadow = true;
    parasol.add(pole, canopy);
    this.group.add(parasol);
  }

  private buildOuterPerimeter(): void {
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x6b5c4d, roughness: 0.88 });
    const h = 4.5;
    const s = WORLD_HALF_SIZE + 2;
    const walls: [number, number, number, number][] = [
      [0, -s, s * 2 + 4, 4],
      [0, s, s * 2 + 4, 4],
      [-s, 0, 4, s * 2 + 4],
      [s, 0, 4, s * 2 + 4],
    ];
    for (const [cx, cz, w, d] of walls) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
      mesh.position.set(cx, h * 0.5, cz);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  private buildRoadGraph(): void {
    // 5x5 grid intersections on main avenues, skipping (0,0) and routing around pagoda ring
    const indexMap = new Map<string, number>();
    const addNode = (x: number, z: number): number => {
      const key = `${x},${z}`;
      const existing = indexMap.get(key);
      if (existing !== undefined) return existing;
      const id = this.roadNodes.length;
      this.roadNodes.push({ id, x, z, neighbors: [] });
      indexMap.set(key, id);
      return id;
    };

    const connect = (a: number, b: number): void => {
      if (!this.roadNodes[a].neighbors.includes(b)) this.roadNodes[a].neighbors.push(b);
      if (!this.roadNodes[b].neighbors.includes(a)) this.roadNodes[b].neighbors.push(a);
    };

    // Grid nodes excluding center (0,0)
    for (const x of AVENUE_COORDS) {
      for (const z of AVENUE_COORDS) {
        if (x === 0 && z === 0) continue;
        addNode(x, z);
      }
    }

    // Ring road nodes around pagoda at radius 22
    const rN = addNode(0, -22);
    const rE = addNode(22, 0);
    const rS = addNode(0, 22);
    const rW = addNode(-22, 0);
    const rNE = addNode(16, -16);
    const rSE = addNode(16, 16);
    const rSW = addNode(-16, 16);
    const rNW = addNode(-16, -16);

    connect(rN, rNE);
    connect(rNE, rE);
    connect(rE, rSE);
    connect(rSE, rS);
    connect(rS, rSW);
    connect(rSW, rW);
    connect(rW, rNW);
    connect(rNW, rN);

    // Connect outer grid edges along avenues
    for (let i = 0; i < AVENUE_COORDS.length; i++) {
      for (let j = 0; j < AVENUE_COORDS.length; j++) {
        const x = AVENUE_COORDS[i];
        const z = AVENUE_COORDS[j];
        if (x === 0 && z === 0) continue;
        const id = indexMap.get(`${x},${z}`)!;

        if (i + 1 < AVENUE_COORDS.length) {
          const nx = AVENUE_COORDS[i + 1];
          if (!(nx === 0 && z === 0)) {
            connect(id, indexMap.get(`${nx},${z}`)!);
          }
        }
        if (j + 1 < AVENUE_COORDS.length) {
          const nz = AVENUE_COORDS[j + 1];
          if (!(x === 0 && nz === 0)) {
            connect(id, indexMap.get(`${x},${nz}`)!);
          }
        }
      }
    }

    // Link cardinal avenues to pagoda ring nodes
    connect(indexMap.get('0,-48')!, rN);
    connect(indexMap.get('48,0')!, rE);
    connect(indexMap.get('0,48')!, rS);
    connect(indexMap.get('-48,0')!, rW);
  }

  private buildKnockableProps(): void {
    // Place colorful tea stools, bamboo baskets, and market crates near avenue corners
    const stoolGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.42, 8);
    const crateGeo = new THREE.BoxGeometry(0.65, 0.55, 0.65);
    const basketGeo = new THREE.CylinderGeometry(0.34, 0.24, 0.46, 10);

    for (const ax of AVENUE_COORDS) {
      for (const az of AVENUE_COORDS) {
        if (ax === 0 && az === 0) continue;
        for (let k = 0; k < 2; k++) {
          const sideX = k === 0 ? -7.4 : 7.4;
          const sideZ = k === 0 ? 8.2 : -8.2;
          const px = ax + sideX;
          const pz = az + sideZ;
          if (Math.abs(px) > 130 || Math.abs(pz) > 130) continue;

          const variant = (Math.abs(ax + az) + k) % 3;
          let mesh: THREE.Mesh;
          if (variant === 0) {
            mesh = new THREE.Mesh(
              stoolGeo,
              k === 0 ? this.sharedPropMatRed : this.sharedPropMatBlue,
            );
            mesh.position.set(px, 0.21, pz);
          } else if (variant === 1) {
            mesh = new THREE.Mesh(crateGeo, this.sharedPropMatWood);
            mesh.position.set(px, 0.275, pz);
          } else {
            mesh = new THREE.Mesh(basketGeo, this.sharedPropMatBamboo);
            mesh.position.set(px, 0.23, pz);
          }
          mesh.castShadow = true;
          this.group.add(mesh);

          this.props.push({
            mesh,
            homePos: mesh.position.clone(),
            pos: mesh.position.clone(),
            vel: new THREE.Vector3(),
            angVel: new THREE.Vector3(),
            radius: 0.45,
            knocked: false,
            resetTimer: 0,
          });
        }
      }
    }
  }

  private buildPickups(): void {
    const cupMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 0.9,
      roughness: 0.25,
    });
    const saucerMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.45,
    });
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });

    for (let i = 0; i < 6; i++) {
      const p = this.pickupPositions[i % this.pickupPositions.length];
      const group = new THREE.Group();
      group.position.set(p.x, 0, p.z);

      const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.5, 0.1, 14), saucerMat);
      saucer.position.y = 0.85;
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.3, 0.55, 14), cupMat);
      cup.position.y = 1.15;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 4.5, 12), beamMat);
      beam.position.y = 2.25;

      group.add(saucer, cup, beam);
      this.group.add(group);

      this.pickups.push({
        group,
        pos: p.clone(),
        active: true,
        respawnTimer: 0,
      });
    }
  }

  update(dt: number, elapsedTime: number, playerPos: THREE.Vector3): void {
    // Animate tea pickups
    for (const pk of this.pickups) {
      if (pk.active) {
        pk.group.rotation.y = elapsedTime * 2.1;
        pk.group.children[0].position.y = 0.85 + Math.sin(elapsedTime * 3.5) * 0.14;
        pk.group.children[1].position.y = 1.15 + Math.sin(elapsedTime * 3.5) * 0.14;
      } else {
        pk.respawnTimer -= dt;
        if (pk.respawnTimer <= 0) {
          // Respawn at a spot not right on top of player
          const candidates = this.pickupPositions.filter(
            (cand) => cand.distanceToSquared(playerPos) > 25 * 25,
          );
          const chosen =
            candidates[Math.floor(Math.random() * candidates.length)] ?? this.pickupPositions[0];
          pk.pos.copy(chosen);
          pk.group.position.set(chosen.x, 0, chosen.z);
          pk.active = true;
          pk.group.visible = true;
        }
      }
    }

    // Update knocked props physics & reset when far away
    for (const prop of this.props) {
      if (!prop.knocked) continue;
      prop.resetTimer -= dt;
      prop.pos.addScaledVector(prop.vel, dt);
      prop.vel.y -= 18 * dt;
      prop.vel.x *= Math.max(0, 1 - 2.4 * dt);
      prop.vel.z *= Math.max(0, 1 - 2.4 * dt);

      if (prop.pos.y < prop.homePos.y) {
        prop.pos.y = prop.homePos.y;
        prop.vel.y = Math.abs(prop.vel.y) * 0.35;
        if (prop.vel.y < 0.4) prop.vel.y = 0;
      }

      prop.mesh.position.copy(prop.pos);
      prop.mesh.rotation.x += prop.angVel.x * dt;
      prop.mesh.rotation.y += prop.angVel.y * dt;
      prop.mesh.rotation.z += prop.angVel.z * dt;
      prop.angVel.multiplyScalar(Math.max(0, 1 - 2.0 * dt));

      if (prop.resetTimer <= 0 && prop.pos.distanceToSquared(playerPos) > 35 * 35) {
        prop.knocked = false;
        prop.pos.copy(prop.homePos);
        prop.vel.set(0, 0, 0);
        prop.angVel.set(0, 0, 0);
        prop.mesh.position.copy(prop.homePos);
        prop.mesh.rotation.set(0, 0, 0);
      }
    }
  }

  resolveCircleCollision(pos: THREE.Vector3, vel: THREE.Vector3, radius: number): CollisionResult {
    let collided = false;
    let maxImpact = 0;
    let outNX = 0;
    let outNZ = 0;

    // 1. World perimeter
    const limit = WORLD_HALF_SIZE - radius;
    if (pos.x < -limit) {
      pos.x = -limit;
      if (vel.x < 0) {
        maxImpact = Math.max(maxImpact, -vel.x);
        vel.x *= -0.25;
      }
      collided = true;
      outNX = 1;
    } else if (pos.x > limit) {
      pos.x = limit;
      if (vel.x > 0) {
        maxImpact = Math.max(maxImpact, vel.x);
        vel.x *= -0.25;
      }
      collided = true;
      outNX = -1;
    }
    if (pos.z < -limit) {
      pos.z = -limit;
      if (vel.z < 0) {
        maxImpact = Math.max(maxImpact, -vel.z);
        vel.z *= -0.25;
      }
      collided = true;
      outNZ = 1;
    } else if (pos.z > limit) {
      pos.z = limit;
      if (vel.z > 0) {
        maxImpact = Math.max(maxImpact, vel.z);
        vel.z *= -0.25;
      }
      collided = true;
      outNZ = -1;
    }

    // 2. Central Golden Pagoda circular plinth
    const pagMinDist = PAGODA_COLLISION_RADIUS + radius;
    const pdSq = pos.x * pos.x + pos.z * pos.z;
    if (pdSq < pagMinDist * pagMinDist && pdSq > 1e-6) {
      const dist = Math.sqrt(pdSq);
      const nx = pos.x / dist;
      const nz = pos.z / dist;
      pos.x = nx * pagMinDist;
      pos.z = nz * pagMinDist;
      const vn = vel.x * nx + vel.z * nz;
      if (vn < 0) {
        maxImpact = Math.max(maxImpact, -vn);
        vel.x -= nx * vn * 1.15;
        vel.z -= nz * vn * 1.15;
      }
      collided = true;
      outNX = nx;
      outNZ = nz;
    }

    // 3. Building AABBs
    for (const box of this.colliders) {
      const closestX = Math.max(box.minX, Math.min(pos.x, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(pos.z, box.maxZ));
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        let nx = 0;
        let nz = 0;
        let overlap = 0;

        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          nx = dx / dist;
          nz = dz / dist;
          overlap = radius - dist;
        } else {
          // Center inside AABB: push out nearest face
          const dl = Math.abs(pos.x - box.minX);
          const dr = Math.abs(box.maxX - pos.x);
          const dt = Math.abs(pos.z - box.minZ);
          const db = Math.abs(box.maxZ - pos.z);
          const m = Math.min(dl, dr, dt, db);
          if (m === dl) {
            nx = -1;
            overlap = dl + radius;
          } else if (m === dr) {
            nx = 1;
            overlap = dr + radius;
          } else if (m === dt) {
            nz = -1;
            overlap = dt + radius;
          } else {
            nz = 1;
            overlap = db + radius;
          }
        }

        pos.x += nx * overlap;
        pos.z += nz * overlap;

        const vn = vel.x * nx + vel.z * nz;
        if (vn < 0) {
          maxImpact = Math.max(maxImpact, -vn);
          vel.x -= nx * vn * 1.12;
          vel.z -= nz * vn * 1.12;
        }
        collided = true;
        outNX = nx;
        outNZ = nz;
      }
    }

    return { collided, impactSpeed: maxImpact, normalX: outNX, normalZ: outNZ };
  }

  hasLineOfSight(ax: number, az: number, bx: number, bz: number, pad = 0.8): boolean {
    const dx = bx - ax;
    const dz = bz - az;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-4) return true;

    // Check Pagoda circle intersection
    const tPag = Math.max(0, Math.min(1, (-ax * dx - az * dz) / lenSq));
    const px = ax + dx * tPag;
    const pz = az + dz * tPag;
    if (px * px + pz * pz < (PAGODA_COLLISION_RADIUS + pad) ** 2) {
      return false;
    }

    // Slab ray-segment vs building AABBs
    for (const b of this.colliders) {
      const minX = b.minX - pad;
      const maxX = b.maxX + pad;
      const minZ = b.minZ - pad;
      const maxZ = b.maxZ + pad;

      let tMin = 0;
      let tMax = 1;

      if (Math.abs(dx) < 1e-6) {
        if (ax < minX || ax > maxX) continue;
      } else {
        const inv = 1 / dx;
        let t1 = (minX - ax) * inv;
        let t2 = (maxX - ax) * inv;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }

      if (Math.abs(dz) < 1e-6) {
        if (az < minZ || az > maxZ) continue;
      } else {
        const inv = 1 / dz;
        let t1 = (minZ - az) * inv;
        let t2 = (maxZ - az) * inv;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }

      return false;
    }
    return true;
  }

  findNearestRoadNode(x: number, z: number): RoadNode {
    let best = this.roadNodes[0];
    let bestDist = Infinity;
    for (const node of this.roadNodes) {
      const d = (node.x - x) ** 2 + (node.z - z) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = node;
      }
    }
    return best;
  }

  getNextRoadWaypoint(fromX: number, fromZ: number, toX: number, toZ: number): RoadNode {
    const start = this.findNearestRoadNode(fromX, fromZ);
    const goal = this.findNearestRoadNode(toX, toZ);
    if (start.id === goal.id) return goal;

    const visited = new Set<number>([start.id]);
    const parent = new Map<number, number>();
    const queue: number[] = [start.id];

    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (curr === goal.id) break;
      for (const next of this.roadNodes[curr].neighbors) {
        if (!visited.has(next)) {
          visited.add(next);
          parent.set(next, curr);
          queue.push(next);
        }
      }
    }

    if (!parent.has(goal.id)) return start;
    let step = goal.id;
    while (parent.get(step) !== undefined && parent.get(step) !== start.id) {
      step = parent.get(step)!;
    }

    // If already very close to start node, advance to step
    const distStartSq = (start.x - fromX) ** 2 + (start.z - fromZ) ** 2;
    return distStartSq < 49 ? this.roadNodes[step] : start;
  }

  getMainAvenueSpawnPoints(): THREE.Vector3[] {
    return [
      new THREE.Vector3(-48, 0, 48),
      new THREE.Vector3(22, 0, 0),
      new THREE.Vector3(48, 0, 48),
      new THREE.Vector3(-48, 0, -48),
      new THREE.Vector3(48, 0, -48),
      new THREE.Vector3(0, 0, -48),
      new THREE.Vector3(-96, 0, 0),
      new THREE.Vector3(96, 0, 0),
    ];
  }

  static get avenueHalfWidth(): number {
    return AVENUE_HALF_WIDTH;
  }
}
