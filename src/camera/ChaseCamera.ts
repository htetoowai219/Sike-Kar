import * as THREE from 'three';
import { forwardFromYaw, rightFromYaw } from '../types';
import { TownWorld } from '../world/TownWorld';

export class ChaseCamera {
  readonly camera: THREE.PerspectiveCamera;

  private readonly currentPos = new THREE.Vector3(0, 5.2, 47);
  private readonly currentLook = new THREE.Vector3(0, 1.4, 34);
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();

  private trauma = 0;
  private shakeClock = 0;
  private reduceShake = false;
  private titleAngle = 0.4;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.25, 320);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  setReduceShake(reduce: boolean): void {
    this.reduceShake = reduce;
  }

  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  reset(targetPos: THREE.Vector3, yaw: number): void {
    forwardFromYaw(yaw, this.tmpFwd);
    this.currentPos.copy(targetPos).addScaledVector(this.tmpFwd, -8.5);
    this.currentPos.y = targetPos.y + 4.4;
    this.currentLook.copy(targetPos).addScaledVector(this.tmpFwd, 4.5);
    this.currentLook.y = targetPos.y + 1.4;
    this.trauma = 0;
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  updateTitleOrbit(dt: number, targetPos: THREE.Vector3): void {
    this.titleAngle += dt * 0.28;
    const radius = 9.5;
    this.camera.position.set(
      targetPos.x + Math.sin(this.titleAngle) * radius,
      3.8,
      targetPos.z + Math.cos(this.titleAngle) * radius,
    );
    this.camera.lookAt(targetPos.x, 1.4, targetPos.z - 2.0);
    this.camera.fov = 56;
    this.camera.updateProjectionMatrix();
  }

  update(
    dt: number,
    targetPos: THREE.Vector3,
    yaw: number,
    speed: number,
    isDrifting: boolean,
    isBoosting: boolean,
    lookBack: boolean,
    world: TownWorld,
  ): void {
    forwardFromYaw(yaw, this.tmpFwd);
    rightFromYaw(yaw, this.tmpRight);

    const dirMult = lookBack ? -1 : 1;
    const followDist = lookBack ? 7.5 : 8.2 + Math.min(2.2, Math.abs(speed) * 0.08);
    const followHeight = lookBack ? 3.5 : 4.25;

    // Slight rightward bias (+0.25) so both the left bicycle driver and right passenger sidecar are framed cleanly
    this.desiredPos
      .copy(targetPos)
      .addScaledVector(this.tmpFwd, -followDist * dirMult)
      .addScaledVector(this.tmpRight, 0.25 * dirMult);
    this.desiredPos.y = targetPos.y + followHeight;

    // Prevent ground buildings/awnings from obstructing view (skip when elevated on flyover)
    if (
      targetPos.y < 2.0 &&
      !world.hasLineOfSight(targetPos.x, targetPos.z, this.desiredPos.x, this.desiredPos.z, 1.15)
    ) {
      this.desiredPos.lerp(targetPos, 0.52);
      this.desiredPos.y = targetPos.y + followHeight + 2.2;
    }

    // Keep camera safely above the surface (e.g. when climbing or crossing the flyover bridge)
    const camGroundY = world.getSurfaceHeight(this.desiredPos.x, this.desiredPos.z, targetPos.y);
    this.desiredPos.y = Math.max(this.desiredPos.y, camGroundY + 2.4);

    this.desiredLook
      .copy(targetPos)
      .addScaledVector(this.tmpFwd, 4.5 * dirMult)
      .addScaledVector(this.tmpRight, 0.2 * dirMult);
    this.desiredLook.y = targetPos.y + 1.35;

    const posLerp = 1 - Math.exp(-8.5 * dt);
    const lookLerp = 1 - Math.exp(-12.0 * dt);
    this.currentPos.lerp(this.desiredPos, posLerp);
    this.currentLook.lerp(this.desiredLook, lookLerp);

    // Dynamic arcade FOV
    const targetFov = isBoosting ? 72 : isDrifting ? 66 : 58 + Math.min(7, Math.abs(speed) * 0.3);
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-7 * dt));
    this.camera.updateProjectionMatrix();

    // Apply decaying quadratic trauma shake ONLY to camera visual transform
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);

    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - 1.35 * dt);
      if (!this.reduceShake) {
        const shake = this.trauma * this.trauma;
        this.shakeClock += dt * 34;
        const ox = 0.55 * shake * Math.sin(this.shakeClock * 1.7);
        const oy = 0.38 * shake * Math.sin(this.shakeClock * 2.3);
        const roll = 0.055 * shake * Math.sin(this.shakeClock * 1.1);
        this.camera.position.x += ox;
        this.camera.position.y += oy;
        this.camera.rotation.z += roll;
      }
    }
  }
}
