import type { PerspectiveCamera } from 'three';
import { Vector3 } from 'three';
import type { CameraMode } from '../contracts/camera';
import type { VehicleState } from '../contracts/vehicle';

/** Point of the car that the camera looks at, above its origin. */
const PIVOT_Y = 1.25;
const CHASE = { distance: 5.6, distancePerSpeed: 0.035, pitch: 0.2, yawRate: 5 };
const ORBIT = { distance: 7.5, min: 4, max: 25, minPitch: 0.03, maxPitch: 1.35 };
/** In front of the windscreen, so the bonnet is in view and the glass is not. */
const HOOD = new Vector3(0, 1.17, -0.85);
/** Extra field of view at SPEED_FOV_AT and above. It is what makes speed feel fast. */
const SPEED_FOV = 14;
const SPEED_FOV_AT = 50;
/** Below this speed the direction of motion is noise, m/s. */
const MOVING = 4;
/** A jump longer than this in one frame is a reset, not driving. */
const TELEPORT = 12;
const MIN_HEIGHT = 0.35;

/** Free part of the way from `from` to `to`, 0..1. Less than 1 when a building is in between. */
export type FreePath = (from: Vector3, to: Vector3) => number;

/** The three views. Knows nothing about input or the page, so tests can run it. */
export class CameraRig {
  readonly #camera: PerspectiveCamera;
  readonly #target: VehicleState;
  readonly #freePath: FreePath;
  readonly #baseFov: number;

  #mode: CameraMode = 'chase';
  /** Compass direction the camera looks in, before the player's orbit angle. */
  #yaw = 0;
  #reach = 1;
  #orbitYaw = 0.6;
  #orbitPitch = 0.3;
  #orbitDistance = ORBIT.distance;

  readonly #last = new Vector3();
  readonly #pivot = new Vector3();
  readonly #wanted = new Vector3();

  constructor(camera: PerspectiveCamera, target: VehicleState, freePath: FreePath) {
    this.#camera = camera;
    this.#target = target;
    this.#freePath = freePath;
    this.#baseFov = camera.fov;
  }

  get mode(): CameraMode {
    return this.#mode;
  }

  setMode(mode: CameraMode): void {
    this.#mode = mode;
    this.snap();
  }

  /** Turns the orbit view, radians. */
  orbitBy(yaw: number, pitch: number): void {
    this.#orbitYaw += yaw;
    this.#orbitPitch = clamp(this.#orbitPitch + pitch, ORBIT.minPitch, ORBIT.maxPitch);
  }

  /** Above 1 moves the orbit view away. */
  zoomBy(factor: number): void {
    this.#orbitDistance = clamp(this.#orbitDistance * factor, ORBIT.min, ORBIT.max);
  }

  snap(): void {
    this.#yaw = this.#target.heading;
    this.#reach = 1;
    this.#place(Infinity);
  }

  update(dt: number): void {
    const travel = this.#last.distanceTo(this.#target.position);
    if (travel > TELEPORT + this.#target.velocity.length() * dt) this.snap();
    else this.#place(dt);
  }

  restore(): void {
    this.#setFov(this.#baseFov);
  }

  #place(dt: number): void {
    const { position, quaternion, speed } = this.#target;
    this.#last.copy(position);
    this.#setFov(this.#baseFov + SPEED_FOV * smooth(Math.abs(speed) / SPEED_FOV_AT));

    if (this.#mode === 'hood') {
      this.#camera.position.copy(HOOD).applyQuaternion(quaternion).add(position);
      this.#camera.quaternion.copy(quaternion);
      return;
    }

    // Only the angle is smoothed. A smoothed position would lag behind and shake at high speed.
    this.#yaw += angleBetween(this.#yaw, this.#followHeading()) * ease(CHASE.yawRate, dt);
    if (this.#mode === 'orbit') {
      this.#aim(this.#yaw + this.#orbitYaw, this.#orbitPitch, this.#orbitDistance, dt);
    } else {
      this.#aim(this.#yaw, CHASE.pitch, CHASE.distance + Math.abs(speed) * CHASE.distancePerSpeed, dt);
    }
  }

  /** Looks between the nose and the direction of motion, so a slide shows where the car is going. */
  #followHeading(): number {
    const { heading, speed, velocity } = this.#target;
    if (speed < MOVING) return heading;
    return heading + angleBetween(heading, Math.atan2(velocity.x, -velocity.z)) * 0.6;
  }

  #aim(yaw: number, pitch: number, distance: number, dt: number): void {
    const pivot = this.#pivot.copy(this.#target.position);
    pivot.y += PIVOT_Y;
    const flat = Math.cos(pitch) * distance;
    const wanted = this.#wanted.set(
      pivot.x - Math.sin(yaw) * flat,
      pivot.y + Math.sin(pitch) * distance,
      pivot.z + Math.cos(yaw) * flat,
    );
    wanted.y = Math.max(MIN_HEIGHT, wanted.y);
    // In front of a wall at once, back out slowly.
    const free = this.#freePath(pivot, wanted);
    this.#reach = free < this.#reach ? free : this.#reach + (free - this.#reach) * ease(4, dt);
    this.#camera.position.lerpVectors(pivot, wanted, this.#reach);
    this.#camera.lookAt(pivot);
  }

  #setFov(fov: number): void {
    if (Math.abs(this.#camera.fov - fov) < 0.01) return;
    this.#camera.fov = fov;
    this.#camera.updateProjectionMatrix();
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Share of the remaining way to go in `dt`, the same at any frame rate. */
function ease(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

function smooth(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/** Shortest turn from `a` to `b`, in [-PI, PI]. */
function angleBetween(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}
