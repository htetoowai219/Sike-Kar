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
}

export class SikeKarController {
  readonly position = new THREE.Vector3(0, 0, 38);
  readonly velocity = new THREE.Vector3();

  yaw = 0; // 0 faces -Z (toward the Golden Pagoda)
  moveYaw = 0; // actual velocity heading (diverges from yaw during drifts)
  speed = 0; // signed speed along moveYaw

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
    this.syncTransform();
    this.bus.emit('healthChanged', { health: this.health, maxHealth: this.maxHealth });
    this.bus.emit('driftChanged', { isDrifting: false, charge: 0, tier: 0, boostActive: false });
  }

  applyDamage(amount: number, ignoreInvuln = false): boolean {
    if (!ignoreInvuln && this.invulnTimer > 0) return false;
    this.health = Math.max(0, this.health - amount);
    this.invulnTimer = 0.75;
    this.bus.emit('healthChanged', { health: this.health, maxHealth: this.maxHealth });
    return true;
  }

  update(
    dt: number,
    input: InputState,
    world: TownWorld,
    callbacks: SikeKarUpdateCallbacks,
  ): { driftSlipRatio: number } {
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);

    // Boost countdown
    if (this.boostTimer > 0) {
      this.boostTimer = Math.max(0, this.boostTimer - dt);
      if (this.boostTimer === 0) this.boostPower = 0;
    }

    const activeMaxSpeed = this.baseMaxSpeed + (this.boostTimer > 0 ? this.boostPower : 0);

    // 1. Longitudinal acceleration / braking / drag
    let targetAccel = 0;
    if (input.throttle > 0) {
      targetAccel = this.accelForce * input.throttle;
      if (this.boostTimer > 0) targetAccel *= 1.45;
    } else if (input.brake > 0) {
      if (this.speed > 0.8) {
        targetAccel = -30.0 * input.brake; // strong bicycle brake
      } else {
        targetAccel = -10.5 * input.brake; // reverse pedal
      }
    } else {
      // Natural rolling resistance
      targetAccel = -this.speed * 1.15;
    }

    // Drifting keeps ~88% speed instead of bogging down
    const driftTopSpeedFactor = this.isDrifting ? 0.9 : 1.0;
    this.speed += targetAccel * dt;
    this.speed = THREE.MathUtils.clamp(
      this.speed,
      this.reverseSpeed,
      activeMaxSpeed * driftTopSpeedFactor,
    );
    if (Math.abs(this.speed) < 0.05 && input.throttle === 0 && input.brake === 0) {
      this.speed = 0;
    }

    const absSpeed = Math.abs(this.speed);
    const speedRatio = THREE.MathUtils.clamp(absSpeed / this.baseMaxSpeed, 0, 1.2);
    const signDir = this.speed >= -0.05 ? 1 : -1;

    // 2. Drift initiation & state management
    if (!this.isDrifting) {
      if (input.drift && this.speed > 6.0 && Math.abs(input.steer) > 0.12) {
        this.isDrifting = true;
        this.driftDir = Math.sign(input.steer); // +1 left, -1 right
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
    const maxSteerRate = 2.45; // rad/s
    let steerTurnRate = 0;

    if (absSpeed > 0.25) {
      const lowSpeedBoost = 0.35 + 0.65 * Math.min(1, absSpeed / 6.0);

      if (this.isDrifting) {
        // Inside drift: player modulates slip with counter-steer or deeper angle
        // Turning into driftDir sharpens rotation; counter-steering widens drift gracefully
        const driftSteer = this.driftDir * 1.35 + input.steer * 1.15;
        steerTurnRate = driftSteer * lowSpeedBoost;
        // Drift charges faster at wider angles and high speed
        const slipMag = Math.abs(normalizeAngle(this.yaw - this.moveYaw));
        this.driftCharge = Math.min(100, this.driftCharge + (34 + slipMag * 46) * dt);
        this.driftScoreAccum += (45 + slipMag * 90) * dt;
      } else {
        // Asymmetric grip turning:
        // Turning RIGHT (steer < 0, toward heavy passenger sidecar) pivots sharper (1.12x)
        // Turning LEFT (steer > 0, swinging heavy sidecar outside) turns wider (0.90x)
        const asymFactor = input.steer < 0 ? 1.12 : 0.9;
        steerTurnRate = input.steer * maxSteerRate * asymFactor * lowSpeedBoost * signDir;
      }

      this.yaw = normalizeAngle(this.yaw + steerTurnRate * dt);

      // PASSENGER-SIDE WEIGHT PULL (+X right sidecar drags & pulls yaw rightward -> yaw decreases)
      if (this.speed > 0.5) {
        const basePull = 0.16; // steady rolling drag toward heavy right sidecar
        const accelPull = 0.22; // driving force on left rear wheel pitches nose right under acceleration
        const rightYawPull =
          (basePull * Math.min(1, speedRatio) +
            accelPull * input.throttle * (1 - 0.35 * Math.min(1, speedRatio))) *
          dt;
        this.yaw = normalizeAngle(this.yaw - rightYawPull);
      }
    }

    // 4. Align moveYaw toward body yaw (tight grip normally, wide slip angle during drift)
    if (this.isDrifting) {
      // Allow up to ~0.68 rad slip angle between chassis yaw and travel vector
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
      const gripAlignRate = 11.5;
      const diff = normalizeAngle(this.yaw - this.moveYaw);
      this.moveYaw = normalizeAngle(this.moveYaw + diff * Math.min(1, dt * gripAlignRate));
    }

    // 5. Integrate Velocity & Position
    forwardFromYaw(this.moveYaw, this.tmpFwd);
    this.velocity.copy(this.tmpFwd).multiplyScalar(this.speed);
    this.position.addScaledVector(this.velocity, dt);

    // 6. Building & Perimeter Collisions (circle-vs-AABB with wall slide)
    const col = world.resolveCircleCollision(this.position, this.velocity, SIKE_KAR_RADIUS);
    if (col.collided) {
      // Project speed back onto moveYaw after wall slide
      forwardFromYaw(this.moveYaw, this.tmpFwd);
      const postSpeed = this.velocity.length();
      if (postSpeed > 0.5) {
        const newMoveYaw = Math.atan2(-this.velocity.x, -this.velocity.z);
        // Only realign if moving mostly forward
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

    // 7. Knockable Props & Pickups
    this.checkProps(world, callbacks);
    this.checkPickups(world, callbacks);

    // 8. Chassis Suspension Visuals (static passenger lean + lateral G + acceleration pitch)
    const slipAngle = normalizeAngle(this.yaw - this.moveYaw);
    const yawRateApprox = steerTurnRate + slipAngle * 1.8;
    // Turning left (+steer) throws weight right (+roll); turning right (-steer) lifts sidecar slightly (-roll)
    this.lateralG = THREE.MathUtils.clamp(yawRateApprox * absSpeed * 0.14, -14, 14);
    const staticPassengerRoll = 0.048; // ~2.8 deg natural lean toward right passenger sidecar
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

    const targetPitch = THREE.MathUtils.clamp(-targetAccel * 0.0028, -0.09, 0.09);
    this.pitchVel += ((targetPitch - this.pitchAngle) * 80 - this.pitchVel * 12) * dt;
    this.pitchAngle += this.pitchVel * dt;

    // 9. Update 3D Sike-Kar Visuals & Drift FX
    this.syncTransform();
    this.mesh.updateVisuals(dt, this.speed, input.steer, this.rollAngle, this.pitchAngle, this.lateralG);

    const driftSlipRatio = this.isDrifting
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

      // Skid marks & sparks under wheels
      this.skidSpawnAccum += dt;
      if (this.skidSpawnAccum >= 0.035) {
        this.skidSpawnAccum = 0;
        this.computeWheelWorldPositions();
        callbacks.onSkidPoint?.(this.tmpWheelPositions, driftSlipRatio);
        if (tier >= 1) {
          callbacks.onDriftSpark?.(this.tmpWheelPositions[2], tier === 2);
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
        prop.vel.set((dx / len) * kick + this.velocity.x * 0.4, 4.5 + Math.random() * 3, (dz / len) * kick + this.velocity.z * 0.4);
        prop.angVel.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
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

        this.health = Math.min(this.maxHealth, this.health + 25);
        this.boostTimer = Math.max(this.boostTimer, 0.85);
        this.boostPower = Math.max(this.boostPower, this.boostExtraSpeed * 0.85);
        this.sound.playPickup();
        this.bus.emit('healthChanged', { health: this.health, maxHealth: this.maxHealth });
        this.bus.emit('scoreChanged', { score: 0, delta: 150 });
        this.bus.emit('popup', { text: 'LAPHET YAY! +25 HP', tone: 'heal' });
        callbacks.onBoostBurst?.(this.position, false);
      }
    }
  }

  private computeWheelWorldPositions(): void {
    forwardFromYaw(this.yaw, this.tmpFwd);
    rightFromYaw(this.yaw, this.tmpRight);

    // 0: Bicycle Rear (-0.46 right, -0.84 fwd), 1: Sidecar Outer (+0.98 right, -0.16 fwd), 2: Center rear spark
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

  private syncTransform(): void {
    this.mesh.root.position.copy(this.position);
    this.mesh.root.rotation.y = this.yaw;
  }
}
