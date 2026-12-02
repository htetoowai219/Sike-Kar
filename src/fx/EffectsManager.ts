import * as THREE from 'three';

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  startScale: number;
}

export class EffectsManager {
  private readonly particles: Particle[] = [];
  private readonly skidMarks: THREE.Mesh[] = [];
  private skidCursor = 0;
  private readonly maxSkids = 220;

  // Real-time wall-clock hit-stop (never relies on scaled dt)
  private hitStopUntil = 0;
  private hitStopScale = 1;
  private hitStopId = 0;

  private readonly sparkMatYellow = new THREE.MeshBasicMaterial({ color: 0xffdf4d });
  private readonly sparkMatOrange = new THREE.MeshBasicMaterial({ color: 0xff6a1a });
  private readonly dustMat = new THREE.MeshBasicMaterial({
    color: 0xd6c8b0,
    transparent: true,
    opacity: 0.55,
  });
  private readonly smokeMat = new THREE.MeshBasicMaterial({
    color: 0x3a3a3d,
    transparent: true,
    opacity: 0.65,
  });
  private readonly skidMat = new THREE.MeshBasicMaterial({
    color: 0x161618,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });

  private readonly boxGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
  private readonly puffGeo = new THREE.SphereGeometry(0.24, 6, 5);
  private readonly skidGeo = new THREE.PlaneGeometry(0.18, 0.55);

  constructor(private readonly scene: THREE.Scene) {
    for (let i = 0; i < this.maxSkids; i++) {
      const m = new THREE.Mesh(this.skidGeo, this.skidMat);
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      this.scene.add(m);
      this.skidMarks.push(m);
    }
  }

  triggerHitStop(durationMs: number, slowScale = 0.08): void {
    this.hitStopId += 1;
    this.hitStopScale = slowScale;
    this.hitStopUntil = Math.max(this.hitStopUntil, performance.now() + durationMs);
  }

  getTimeScale(): number {
    if (this.hitStopUntil === 0) return 1;
    if (performance.now() >= this.hitStopUntil) {
      this.hitStopUntil = 0;
      this.hitStopScale = 1;
      return 1;
    }
    return this.hitStopScale;
  }

  reset(): void {
    this.hitStopUntil = 0;
    this.hitStopScale = 1;
    for (const s of this.skidMarks) s.visible = false;
    for (const p of this.particles) {
      this.scene.remove(p.mesh);
    }
    this.particles.length = 0;
  }

  addSkidMarks(wheelPositions: THREE.Vector3[], yaw: number, intensity: number): void {
    if (intensity < 0.15) return;
    // Place marks under wheel 0 (rear bike) and wheel 1 (outer sidecar)
    for (let idx = 0; idx < 2; idx++) {
      const p = wheelPositions[idx];
      const mark = this.skidMarks[this.skidCursor];
      this.skidCursor = (this.skidCursor + 1) % this.maxSkids;
      mark.position.set(p.x, 0.025, p.z);
      mark.rotation.set(-Math.PI / 2, 0, yaw);
      mark.visible = true;
    }
  }

  spawnDriftSparks(pos: THREE.Vector3, superTier: boolean): void {
    const count = superTier ? 3 : 2;
    const mat = superTier ? this.sparkMatOrange : this.sparkMatYellow;
    for (let i = 0; i < count; i++) {
      this.spawnParticle(
        pos.x + (Math.random() - 0.5) * 0.3,
        0.15,
        pos.z + (Math.random() - 0.5) * 0.3,
        (Math.random() - 0.5) * 5.5,
        1.8 + Math.random() * 3.5,
        (Math.random() - 0.5) * 5.5,
        0.28 + Math.random() * 0.15,
        9,
        1.1,
        this.boxGeo,
        mat,
      );
    }
  }

  spawnBoostBurst(pos: THREE.Vector3, superTier: boolean): void {
    const mat = superTier ? this.sparkMatOrange : this.sparkMatYellow;
    for (let i = 0; i < 16; i++) {
      this.spawnParticle(
        pos.x + (Math.random() - 0.5) * 0.8,
        0.4 + Math.random() * 0.4,
        pos.z + (Math.random() - 0.5) * 0.8,
        (Math.random() - 0.5) * 8,
        2 + Math.random() * 4,
        (Math.random() - 0.5) * 8,
        0.45,
        6,
        1.3,
        this.boxGeo,
        mat,
      );
    }
  }

  spawnImpactBurst(pos: THREE.Vector3, count = 12): void {
    for (let i = 0; i < count; i++) {
      this.spawnParticle(
        pos.x,
        0.6,
        pos.z,
        (Math.random() - 0.5) * 10,
        2.5 + Math.random() * 5.5,
        (Math.random() - 0.5) * 10,
        0.45 + Math.random() * 0.25,
        14,
        1.2,
        this.boxGeo,
        i % 2 === 0 ? this.sparkMatOrange : this.dustMat,
      );
    }
  }

  spawnSmoke(pos: THREE.Vector3): void {
    this.spawnParticle(
      pos.x + (Math.random() - 0.5) * 0.7,
      1.0,
      pos.z + (Math.random() - 0.5) * 0.7,
      (Math.random() - 0.5) * 1.4,
      2.2 + Math.random() * 1.8,
      (Math.random() - 0.5) * 1.4,
      0.85,
      -0.8,
      1.3,
      this.puffGeo,
      this.smokeMat,
    );
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    gravity: number,
    startScale: number,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
  ): void {
    if (this.particles.length >= 160) {
      const oldest = this.particles.shift()!;
      this.scene.remove(oldest.mesh);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(startScale);
    this.scene.add(mesh);
    this.particles.push({
      mesh,
      vel: new THREE.Vector3(vx, vy, vz),
      life: maxLife,
      maxLife,
      gravity,
      startScale,
    });
  }

  update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.mesh.position.y < 0.08) {
        p.mesh.position.y = 0.08;
        p.vel.y *= -0.35;
      }
      const ratio = p.life / p.maxLife;
      p.mesh.scale.setScalar(p.startScale * ratio);
    }
  }
}
