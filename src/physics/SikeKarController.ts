import * as THREE from 'three';
import {
  EventBus,
  InputState,
  SIKE_KAR_RADIUS,
  forwardFromYaw,
  normalizeAngle,
  rightFromYaw,
} from '../types';
import { SikeKarMesh } from '../entities/SikeKarMesh';
import { TownWorld } from '../world/TownWorld';
import { SoundEngine } from '../audio/SoundEngine';

export interface SikeKarUpdateCallbacks {
  onImpact?: (strength: number, pos: THREE.Vector3) => void;
  onDriftSpark?: (pos: THREE.Vector3, superTier: boolean) => void;
  onBoostBurst?: (pos: THREE.Vector3, superTier: boolean) => void;
  onPropKnocked?: (pos: THREE.Vector3) => void;
  onSkidPoint?: (wheelPositions: THREE.Vector3[], intensity: number) => void;
  onCrateShatter?: (pos: THREE.Vector3) => void;
  onLaphetYayCollected?: () => void;
  onJumpLand?: (pos: THREE.Vector3) => void;
}

export class SikeKarController {
  readonly position = new THREE.Vector3(0, 0, 38);
  readonly velocity = new THREE.Vector3();

  yaw = 0; // 0 faces -Z (toward the Golden Pagoda)
  moveYaw = 0; // actual velocity heading (diverges from yaw during drifts)
  speed = 0; // signed speed along moveYaw

  // Vertical jump & ramp flight
  verticalVel = 0;
  isAirborne = false;

  // Dynamic obstacle / skill tracking
  tarExposure = 0; // 0..3.0s
  crateSlowTimer = 0;
  timeSincePoliceHit = 99;

  // Suspension visual state (applied only to mesh.tiltPivot)
  rollAngle = 0.048; // Resting lean toward heavy right (+X) passenger sidecar!
  private rollVel = 0;
  pitchAngle = 0;
  private pitchVel = 0;
  lateralG = 0;

  // Drift & Boost state
  isDrifting = false;
  driftDir = 0; // -1 = drifting right, +1 = drifting left
  driftCharge = 0; // 0..100
  driftScoreAccum = 0;
  bestDriftScore = 0;
  boostTimer = 0;
  boostPower = 0;
  invulnTimer = 0;

  // Health / Sturdiness
  health = 100;
  readonly maxHealth = 100;

  // Tuned constants
  readonly baseMaxSpeed = 23.5; // ~84 km/h arcade brisk pace
  readonly boostExtraSpeed = 9.5;
  readonly accelForce = 18.5;
  readonly reverseSpeed = -8.0;

  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpWheelPositions = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  private prevTier: 0 | 1 | 2 = 0;
  private skidSpawnAccum = 0;

  constructor(
    readonly mesh: SikeKarMesh,
    private readonly bus: EventBus,
    private readonly sound: SoundEngine,
  ) {
    this.reset();
  }

  reset(): void {
    this.position.set(0, 0, 38);
    this.velocity.set(0, 0, 0);
    this.yaw = 0;
    this.moveYaw = 0;
    this.speed = 0;
    this.verticalVel = 0;
    this.isAirborne = false;
    this.tarExposure = 0;
    this.crateSlowTimer = 0;
    this.timeSincePoliceHit = 99;
    this.rollAngle = 0.048;
    this.rollVel = 0;
    this.pitchAngle = 0;
    this.pitchVel = 0;
    this.lateralG = 0;
    this.isDrifting = false;
    this.driftDir = 0;
    this.driftCharge = 0;
    this.driftScoreAccum = 0;
    this.bestDriftScore = 0;
    this.boostTimer = 0;
    this.boostPower = 0;
    this.invulnTimer = 0;
    this.health = this.maxHealth;
    this.prevTier = 0;
    this.mesh.setStealthVisual(false);
    this.syncTransform();
    this.bus.emit('healthChanged', { health: this.health, maxHealth: this.maxHealth });
    this.bus.emit('driftChanged', { isDrifting: false, charge: 0, tier: 0, boostActive: false });
  }

  launchJump(upVel: number, minForwardSpeed = 10): void {
    if (this.position.y <= 0.15) {
      this.verticalVel = upVel;
      this.isAirborne = true;
      if (this.speed >= 0) {
        this.speed = Math.max(this.speed, minForwardSpeed);
      }
    }
  }

  applyDamage(amount: number, ignoreInvuln = false): boolean {
    if (!ignoreInvuln && this.invulnTimer > 0) return false;
    this.health = Math.max(0, this.health - amount);
    this.invulnTimer = 0.75;
    this.bus.emit('healthChanged', { health: this.health, maxHealth: this.maxHealth });
    return true;
  }

  syncTransform(): void {
    this.mesh.root.position.copy(this.position);
    this.mesh.root.rotation.y = this.yaw;
  }

  update(
    dt: number,
    input: InputState,
    world: TownWorld,
    callbacks: SikeKarUpdateCallbacks,
  ): { driftSlipRatio: number } {
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.crateSlowTimer > 0) this.crateSlowTimer = Math.max(0, this.crateSlowTimer - dt);
    this.timeSincePoliceHit = Math.min(99, this.timeSincePoliceHit + dt);

    // Boost countdown
    if (this.boostTimer > 0) {
      this.boostTimer = Math.max(0, this.boostTimer - dt);
      if (this.boostTimer === 0) this.boostPower = 0;
    }

    // Vertical gravity & landing
    if (this.position.y > 0 || this.verticalVel > 0) {
      const wasHigh = this.position.y > 0.6;
      this.verticalVel -= 24.0 * dt;
      this.position.y += this.verticalVel * dt;
      if (this.position.y <= 0) {
        this.position.y = 0;
        this.verticalVel = 0;
        this.isAirborne = false;
        if (wasHigh) {
          this.sound.playImpact(0.3);
          callbacks.onJumpLand?.(this.position);
        }
      } else {
        this.isAirborne = true;
      }
    } else {
      this.isAirborne = false;
    }

    // Tar puddle slowdown (20% initial up to 80% over 3s) when grounded
    let tarFactor = 1.0;
    if (this.position.y < 0.65 && world.isPointInTar(this.position.x, this.position.z, true)) {
      this.tarExposure = Math.min(3.0, this.tarExposure + dt);
      tarFactor = 1 - (0.2 + 0.6 * (this.tarExposure / 3.0));
    } else {
      this.tarExposure = Math.max(0, this.tarExposure - dt * 2.0);
    }

    const crateFactor = this.crateSlowTimer > 0 ? 0.6 : 1.0;
    const activeMaxSpeed =
      (this.baseMaxSpeed + (this.boostTimer > 0 ? this.boostPower : 0)) * tarFactor * crateFactor;

    // 1. Longitudinal acceleration / braking / drag
    let targetAccel = 0;
    if (input.throttle > 0) {
      targetAccel = this.accelForce * input.throttle * (tarFactor < 1 ? 0.72 : 1.0);
      if (this.boostTimer > 0) targetAccel *= 1.45;
    } else if (input.brake > 0) {
      if (this.speed > 0.8) {
        targetAccel = -30.0 * input.brake;
      } else {
        targetAccel = -10.5 * input.brake;
      }
    } else {
      targetAccel = -this.speed * 1.15;
    }

    const driftTopSpeedFactor = this.isDrifting ? 0.9 : 1.0;
    this.speed += targetAccel * dt;
    const maxFwd = activeMaxSpeed * driftTopSpeedFactor;
    if (this.speed > maxFwd) {
      // Smoothly clamp down when hitting tar or crate
      this.speed = THREE.MathUtils.lerp(this.speed, maxFwd, Math.min(1, dt * 8.5));
    }
    this.speed = Math.max(this.reverseSpeed * tarFactor, this.speed);

    if (Math.abs(this.speed) < 0.05 && input.throttle === 0 && input.brake === 0) {
      this.speed = 0;
    }

    const absSpeed = Math.abs(this.speed);
    const speedRatio = THREE.MathUtils.clamp(absSpeed / this.baseMaxSpeed, 0, 1.2);
    const signDir = this.speed >= -0.05 ? 1 : -1;

    // 2. Drift initiation & state management (grounded only)
    if (!this.isDrifting) {
      if (!this.isAirborne && input.drift && this.speed > 6.0 && Math.abs(input.steer) > 0.12) {
        this.isDrifting = true;
        this.driftDir = Math.sign(input.steer);
        this.driftCharge = 0;
        this.driftScoreAccum = 0;
        this.prevTier = 0;
      }
    } else {
      const keepDrift = input.drift && this.speed > 4.2;
      if (!keepDrift) {
        this.releaseDrift(callbacks);
      }
    }

    // 3. Steering & Asymmetric Side-Heavy Passenger Pull
    const maxSteerRate = 2.45;
    let steerTurnRate = 0;

    if (absSpeed > 0.25) {
      const lowSpeedBoost = 0.35 + 0.65 * Math.min(1, absSpeed / 6.0);
      const airControl = this.isAirborne ? 0.45 : 1.0;

      if (this.isDrifting) {
        const driftSteer = this.driftDir * 1.35 + input.steer * 1.15;
        steerTurnRate = driftSteer * lowSpeedBoost * airControl;
        const slipMag = Math.abs(normalizeAngle(this.yaw - this.moveYaw));
        if (!this.isAirborne) {
          this.driftCharge = Math.min(100, this.driftCharge + (34 + slipMag * 46) * dt);
          this.driftScoreAccum += (45 + slipMag * 90) * dt;
        }
      } else {
        const asymFactor = input.steer < 0 ? 1.12 : 0.9;
        steerTurnRate = input.steer * maxSteerRate * asymFactor * lowSpeedBoost * signDir * airControl;
      }

      this.yaw = normalizeAngle(this.yaw + steerTurnRate * dt);

      // PASSENGER-SIDE WEIGHT PULL (+X right sidecar)
      if (this.speed > 0.5 && !this.isAirborne) {
        const basePull = 0.16;
        const accelPull = 0.22;
        const rightYawPull =
          (basePull * Math.min(1, speedRatio) +
            accelPull * input.throttle * (1 - 0.35 * Math.min(1, speedRatio))) *
          dt;
        this.yaw = normalizeAngle(this.yaw - rightYawPull);
      }
    }

    // 4. Align moveYaw toward body yaw
    if (this.isDrifting) {
      const maxSlip = 0.68;
      const desiredMoveYaw = normalizeAngle(this.yaw - this.driftDir * 0.44);
      const diff = normalizeAngle(desiredMoveYaw - this.moveYaw);
      this.moveYaw = normalizeAngle(this.moveYaw + diff * Math.min(1, dt * 4.2));
      const clampedSlip = THREE.MathUtils.clamp(
        normalizeAngle(this.yaw - this.moveYaw),
        -maxSlip,
        maxSlip,
      );
      this.moveYaw = normalizeAngle(this.yaw - clampedSlip);
    } else {
      const gripAlignRate = this.isAirborne ? 3.5 : 11.5;
      const diff = normalizeAngle(this.yaw - this.moveYaw);
      this.moveYaw = normalizeAngle(this.moveYaw + diff * Math.min(1, dt * gripAlignRate));
    }

    // 5. Integrate Horizontal Velocity & Position
    forwardFromYaw(this.moveYaw, this.tmpFwd);
    this.velocity.copy(this.tmpFwd).multiplyScalar(this.speed);
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;

    // 6. Solid Building & Perimeter Collisions (always active even while jumping!)
    const col = world.resolveCircleCollision(this.position, this.velocity, SIKE_KAR_RADIUS);
    if (col.collided) {
      const postSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      if (postSpeed > 0.5) {
        const newMoveYaw = Math.atan2(-this.velocity.x, -this.velocity.z);
        if (Math.abs(normalizeAngle(newMoveYaw - this.moveYaw)) < Math.PI * 0.65) {
          this.moveYaw = newMoveYaw;
          this.speed = postSpeed;
        } else {
          this.speed *= 0.4;
        }
      } else {
        this.speed = 0;
      }

      if (col.impactSpeed > 6.5) {
        const dmg = Math.min(16, (col.impactSpeed - 5.5) * 1.15);
        if (this.applyDamage(dmg)) {
          this.sound.playImpact(Math.min(1, col.impactSpeed / 22));
          callbacks.onImpact?.(Math.min(1, col.impactSpeed / 20), this.position);
        }
      }
    }

    // 7. Dynamic Obstacles: Toll Gates, Breakable Crates, Street Ramps
    const gateCol = world.checkTollGateCollision(
      this.position,
      this.velocity,
      this.position.y,
      SIKE_KAR_RADIUS,
    );
    if (gateCol.collided) {
      this.speed = Math.max(0, this.speed * 0.32);
      if (this.applyDamage(10)) {
        this.sound.playImpact(0.75);
        callbacks.onImpact?.(0.65, this.position);
        this.bus.emit('popup', { text: 'CLOSED TOLL GATE!', tone: 'danger' });
      }
    }

    if (
      world.checkCrateCollisions(this.position, this.position.y, SIKE_KAR_RADIUS, (cratePos) => {
        callbacks.onCrateShatter?.(cratePos);
      })
    ) {
      this.speed *= 0.52;
      this.crateSlowTimer = 0.65;
      this.sound.playImpact(0.55);
      this.bus.emit('scoreChanged', { score: 0, delta: 40 });
      this.bus.emit('popup', { text: 'CRATE SMASH! SLOWED', tone: 'danger' });
    }

    if (this.position.y <= 0.08) {
      const rampVel = world.checkRampLaunch(this.position, this.speed, this.moveYaw);
      if (rampVel > 0) {
        this.launchJump(rampVel, 12);
        this.sound.playJump();
        this.bus.emit('scoreChanged', { score: 0, delta: 100 });
        this.bus.emit('popup', { text: 'RAMP AIR! +100', tone: 'gold' });
      }
    }

    // 8. Knockable Props & Pickups
    if (this.position.y < 0.6) {
      this.checkProps(world, callbacks);
    }
    this.checkPickups(world, callbacks);

    // 9. Chassis Suspension Visuals
    const slipAngle = normalizeAngle(this.yaw - this.moveYaw);
    const yawRateApprox = steerTurnRate + slipAngle * 1.8;
    this.lateralG = THREE.MathUtils.clamp(yawRateApprox * absSpeed * 0.14, -14, 14);
    const staticPassengerRoll = 0.048;
    const leftTurnExtraCompression = input.steer > 0 ? 0.025 * input.steer * speedRatio : 0;
    const targetRoll = THREE.MathUtils.clamp(
      staticPassengerRoll + this.lateralG * 0.016 + leftTurnExtraCompression,
      -0.16,
      0.28,
    );

    const rollStiffness = 75;
    const rollDamping = 11;
    this.rollVel += ((targetRoll - this.rollAngle) * rollStiffness - this.rollVel * rollDamping) * dt;
    this.rollAngle += this.rollVel * dt;

    const airPitch = this.isAirborne ? THREE.MathUtils.clamp(this.verticalVel * 0.024, -0.22, 0.28) : 0;
    const targetPitch = THREE.MathUtils.clamp(-targetAccel * 0.0028 + airPitch, -0.24, 0.3);
    this.pitchVel += ((targetPitch - this.pitchAngle) * 80 - this.pitchVel * 12) * dt;
    this.pitchAngle += this.pitchVel * dt;

    // 10. Update 3D Sike-Kar Visuals & Drift FX
    this.syncTransform();
    this.mesh.updateVisuals(dt, this.speed, input.steer, this.rollAngle, this.pitchAngle, this.lateralG);

    const driftSlipRatio =
      this.isDrifting && !this.isAirborne
        ? THREE.MathUtils.clamp(Math.abs(slipAngle) / 0.55 + 0.35, 0, 1)
        : 0;

    if (this.isDrifting) {
      const tier: 0 | 1 | 2 = this.driftCharge >= 85 ? 2 : this.driftCharge >= 40 ? 1 : 0;
      if (tier !== this.prevTier) {
        this.prevTier = tier;
      }
      this.bus.emit('driftChanged', {
        isDrifting: true,
        charge: this.driftCharge,
        tier,
        boostActive: this.boostTimer > 0,
      });

      if (!this.isAirborne) {
        this.skidSpawnAccum += dt;
        if (this.skidSpawnAccum >= 0.035) {
          this.skidSpawnAccum = 0;
          this.computeWheelWorldPositions();
          callbacks.onSkidPoint?.(this.tmpWheelPositions, driftSlipRatio);
          if (tier >= 1) {
            callbacks.onDriftSpark?.(this.tmpWheelPositions[2], tier === 2);
          }
        }
      }
    } else if (this.boostTimer > 0) {
      this.bus.emit('driftChanged', {
        isDrifting: false,
        charge: 0,
        tier: 0,
        boostActive: true,
      });
    } else {
      this.bus.emit('driftChanged', {
        isDrifting: false,
        charge: 0,
        tier: 0,
        boostActive: false,
      });
    }

    return { driftSlipRatio };
  }

  private releaseDrift(callbacks: SikeKarUpdateCallbacks): void {
    const scoreEarned = Math.round(this.driftScoreAccum);
    if (scoreEarned >= 25) {
      this.bestDriftScore = Math.max(this.bestDriftScore, scoreEarned);
      this.bus.emit('scoreChanged', { score: 0, delta: scoreEarned });
      this.bus.emit('popup', { text: `DRIFT +${scoreEarned}`, tone: 'gold' });
    }

    if (this.driftCharge >= 40) {
      const superTier = this.driftCharge >= 85;
      this.boostTimer = superTier ? 1.55 : 0.95;
      this.boostPower = superTier ? this.boostExtraSpeed * 1.2 : this.boostExtraSpeed;
      this.speed = Math.max(this.speed, this.baseMaxSpeed + this.boostPower * 0.7);
      this.sound.playBoost(superTier);
      this.bus.emit('popup', {
        text: superTier ? 'SUPER SIKE BOOST!' : 'MINI BOOST!',
        tone: 'gold',
      });
      callbacks.onBoostBurst?.(this.position, superTier);
    }

    this.isDrifting = false;
    this.driftDir = 0;
    this.driftCharge = 0;
    this.driftScoreAccum = 0;
    this.prevTier = 0;
  }

  private checkProps(world: TownWorld, callbacks: SikeKarUpdateCallbacks): void {
    const hitRadiusSq = (SIKE_KAR_RADIUS + 0.45) ** 2;
    for (const prop of world.props) {
      if (prop.knocked) continue;
      const dx = prop.pos.x - this.position.x;
      const dz = prop.pos.z - this.position.z;
      if (dx * dx + dz * dz < hitRadiusSq) {
        prop.knocked = true;
        prop.resetTimer = 8.0;
        const kick = Math.max(6, Math.abs(this.speed) * 0.85);
        const len = Math.max(0.01, Math.hypot(dx, dz));
        prop.vel.set(
          (dx / len) * kick + this.velocity.x * 0.4,
          4.5 + Math.random() * 3,
          (dz / len) * kick + this.velocity.z * 0.4,
        );
        prop.angVel.set(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
        );
        this.sound.playImpact(0.25);
        this.bus.emit('scoreChanged', { score: 0, delta: 25 });
        callbacks.onPropKnocked?.(prop.pos);
      }
    }
  }

  private checkPickups(world: TownWorld, callbacks: SikeKarUpdateCallbacks): void {
    for (const pk of world.pickups) {
      if (!pk.active) continue;
      const dx = pk.pos.x - this.position.x;
      const dz = pk.pos.z - this.position.z;
      if (dx * dx + dz * dz < (SIKE_KAR_RADIUS + 1.1) ** 2) {
        pk.active = false;
        pk.group.visible = false;
        pk.respawnTimer = 12.0;

        // Restores +25 HP & reduces active skill cooldown (no speed boost!)
        this.health = Math.min(this.maxHealth, this.health + 25);
        this.sound.playPickup();
        this.bus.emit('healthChanged', { health: this.health, maxHealth: this.maxHealth });
        this.bus.emit('scoreChanged', { score: 0, delta: 150 });
        this.bus.emit('popup', { text: 'LAPHET YAY! +25 HP · -40% CD', tone: 'heal' });
        callbacks.onLaphetYayCollected?.();
      }
    }
  }

  private computeWheelWorldPositions(): void {
    forwardFromYaw(this.yaw, this.tmpFwd);
    rightFromYaw(this.yaw, this.tmpRight);

    this.tmpWheelPositions[0]
      .copy(this.position)
      .addScaledVector(this.tmpRight, -0.46)
      .addScaledVector(this.tmpFwd, -0.84);
    this.tmpWheelPositions[1]
      .copy(this.position)
      .addScaledVector(this.tmpRight, 0.98)
      .addScaledVector(this.tmpFwd, -0.16);
    this.tmpWheelPositions[2]
      .copy(this.position)
      .addScaledVector(this.tmpRight, 0.25)
      .addScaledVector(this.tmpFwd, -0.65);
  }
}
