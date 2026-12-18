import * as THREE from 'three';
import type { TelegraphOrder } from '../types/fleet';
import type { WakeHandle } from './wakes';

export interface PlayerHullConfig {
  startX?: number;
  startZ?: number;
  arenaHalfWidth?: number;
  arenaMinZ?: number;
  arenaMaxZ?: number;
}

export interface PlayerStepOutput {
  dx: number;
  dz: number;
  bowX: number;
  bowZ: number;
  dashTriggered: boolean;
  speedKnots: number;
  headingDeg: number;
  telegraph: TelegraphOrder;
}

/**
 * Controls the player's fast Indian Navy strike craft:
 * - Snappy WASD / Arrow acceleration, braking, and rudder turning (no sluggish drift)
 * - Spacebar Evasive Dash / Boost with short cooldown and wake/foam burst trigger
 * - Player hull integrity tracking
 */
export class PlayerController {
  readonly group: THREE.Group;
  readonly wake: WakeHandle;
  readonly worldPos = new THREE.Vector3();

  x: number;
  z: number;
  yaw = 0;
  speed = 0;
  rudder = 0;
  hullIntegrity = 100;

  dashTimer = 0;
  dashCooldown = 0;
  readonly dashDuration = 0.42;
  readonly dashMaxCooldown = 3.2;

  private readonly startX: number;
  private readonly startZ: number;
  private readonly arenaHalfWidth: number;
  private readonly arenaMinZ: number;
  private readonly arenaMaxZ: number;

  private readonly maxForwardSpeed = 56;
  private readonly maxReverseSpeed = -18;
  private readonly dashSpeed = 118;
  private readonly accelRate = 95;
  private readonly decelRate = 70;
  private readonly turnRate = 2.55; // rad/s for snappy Hunter-Killer helm

  constructor(group: THREE.Group, wake: WakeHandle, config: PlayerHullConfig = {}) {
    this.group = group;
    this.wake = wake;
    this.startX = config.startX ?? 0;
    this.startZ = config.startZ ?? 0;
    this.arenaHalfWidth = config.arenaHalfWidth ?? 275;
    this.arenaMinZ = config.arenaMinZ ?? -1200;
    this.arenaMaxZ = config.arenaMaxZ ?? 400;

    this.x = this.startX;
    this.z = this.startZ;
    this.worldPos.set(this.x, 0, this.z);
    this.group.position.copy(this.worldPos);
  }

  reset(): void {
    this.x = this.startX;
    this.z = this.startZ;
    this.yaw = 0;
    this.speed = 0;
    this.rudder = 0;
    this.hullIntegrity = 100;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.worldPos.set(this.x, 0, this.z);
    this.group.position.copy(this.worldPos);
    this.group.rotation.set(0, 0, 0);
  }

  takeDamage(amount: number): number {
    this.hullIntegrity = Math.max(0, Math.round(this.hullIntegrity - amount));
    return this.hullIntegrity;
  }

  /** Pushes player vessel along XZ plane after hull collision and clamps within strait bounds. */
  applySeparation(dx: number, dz: number, speedScale = 0.84, bounceBack = false): void {
    this.x = THREE.MathUtils.clamp(this.x + dx, -this.arenaHalfWidth, this.arenaHalfWidth);
    this.z = THREE.MathUtils.clamp(this.z + dz, this.arenaMinZ, this.arenaMaxZ);
    if (bounceBack && Math.abs(this.speed) > 3) {
      this.speed = -Math.sign(this.speed) * Math.min(14, Math.abs(this.speed) * 0.45);
    } else {
      this.speed *= speedScale;
    }
    this.worldPos.set(this.x, 0, this.z);
    this.group.position.x = this.x;
    this.group.position.z = this.z;
  }

  triggerDash(): boolean {
    if (this.dashCooldown > 0 || this.dashTimer > 0) return false;
    this.dashTimer = this.dashDuration;
    this.dashCooldown = this.dashMaxCooldown;
    this.speed = Math.max(this.speed, this.dashSpeed);
    return true;
  }

  update(
    delta: number,
    elapsed: number,
    keys: Set<string>,
    dashRequested: boolean,
    sampleWave: (wx: number, wz: number) => number
  ): PlayerStepOutput {
    this.dashCooldown = Math.max(0, this.dashCooldown - delta);
    let dashTriggered = false;
    if (dashRequested) {
      dashTriggered = this.triggerDash();
    }

    const throttleInput =
      (keys.has('w') || keys.has('arrowup') ? 1 : 0) -
      (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
    const rudderInput =
      (keys.has('a') || keys.has('arrowleft') ? 1 : 0) -
      (keys.has('d') || keys.has('arrowright') ? 1 : 0);

    if (this.dashTimer > 0) {
      this.dashTimer = Math.max(0, this.dashTimer - delta);
      this.speed = THREE.MathUtils.lerp(this.speed, this.dashSpeed, delta * 14);
    } else if (throttleInput > 0) {
      this.speed = Math.min(this.maxForwardSpeed, this.speed + this.accelRate * delta);
    } else if (throttleInput < 0) {
      this.speed = Math.max(this.maxReverseSpeed, this.speed - this.accelRate * delta);
    } else {
      // Crisp hydrodynamic drag so there is no sluggish drift
      if (Math.abs(this.speed) < 0.8) {
        this.speed = 0;
      } else {
        const drag = Math.sign(this.speed) * this.decelRate * delta;
        this.speed = Math.abs(drag) >= Math.abs(this.speed) ? 0 : this.speed - drag;
      }
    }

    // Snappy rudder response even at low speed
    this.rudder = THREE.MathUtils.lerp(this.rudder, rudderInput, Math.min(1, delta * 14));
    const turnSign = this.speed < -1 ? -1 : 1;
    this.yaw += this.rudder * this.turnRate * turnSign * delta;

    const prevX = this.x;
    const prevZ = this.z;

    const vx = -Math.sin(this.yaw) * this.speed;
    const vz = -Math.cos(this.yaw) * this.speed;

    this.x = THREE.MathUtils.clamp(this.x + vx * delta, -this.arenaHalfWidth, this.arenaHalfWidth);
    this.z = THREE.MathUtils.clamp(this.z + vz * delta, this.arenaMinZ, this.arenaMaxZ);

    const dx = this.x - prevX;
    const dz = this.z - prevZ;

    this.worldPos.set(this.x, 0, this.z);

    const swellY = sampleWave(this.x, this.z) * 0.55;
    this.group.position.set(this.x, swellY, this.z);
    this.group.rotation.y = this.yaw;

    // Responsive banking into turns + subtle dash pitch
    const turnHeel = -this.rudder * 0.14;
    const dashPitch = this.dashTimer > 0 ? 0.035 : 0;
    this.group.rotation.z = turnHeel + Math.sin(elapsed * 1.4 + this.x * 0.02) * 0.015;
    this.group.rotation.x = dashPitch + Math.cos(elapsed * 1.05 + this.z * 0.02) * 0.01;

    const wakeFactor =
      this.dashTimer > 0 ? 2.6 : Math.max(0.2, Math.abs(this.speed) / 14);
    this.wake.update(elapsed, wakeFactor);

    const bowX = this.x - Math.sin(this.yaw) * 62;
    const bowZ = this.z - Math.cos(this.yaw) * 62;

    const headingDeg = ((-THREE.MathUtils.radToDeg(this.yaw) % 360) + 360) % 360;
    const telegraph: TelegraphOrder =
      this.dashTimer > 0
        ? 'BOOST'
        : this.speed >= 44
          ? 'FLANK'
          : this.speed >= 22
            ? 'FULL'
            : this.speed >= 4
              ? 'HALF'
              : this.speed <= -2
                ? 'REV'
                : 'IDLE';

    return {
      dx,
      dz,
      bowX,
      bowZ,
      dashTriggered,
      speedKnots: Math.abs(this.speed) * 1.25,
      headingDeg,
      telegraph,
    };
  }
}
