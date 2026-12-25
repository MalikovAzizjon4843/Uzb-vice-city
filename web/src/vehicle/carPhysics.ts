import type { Cuboid, DynamicRayCastVehicleController, RigidBody, World } from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import type { Rapier } from '../contracts/game';
import { CollisionGroup, collisionGroups } from '../contracts/game';
import { headingToYaw } from '../contracts/geo';
import { GRAVITY } from '../contracts/units';
import type { DriveInput } from '../contracts/vehicle';
import { Surface } from '../contracts/world';
import type { CarSpec } from './carSpec';
import { Drivetrain } from './drivetrain';
import { approach, clamp } from './math';
import { Pedals } from './pedals';

const UP = new Vector3(0, 1, 0);
const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };
const G = -GRAVITY;

/** Share of the dry asphalt grip. */
const SURFACE_GRIP: Readonly<Record<Surface, number>> = {
  [Surface.Ground]: 0.8,
  [Surface.Asphalt]: 1,
  [Surface.Unpaved]: 0.72,
  [Surface.Grass]: 0.6,
  [Surface.Water]: 0.4,
};
/** Rolling resistance as a share of the car's weight. */
const SURFACE_DRAG: Readonly<Record<Surface, number>> = {
  [Surface.Ground]: 0.03,
  [Surface.Asphalt]: 0.014,
  [Surface.Unpaved]: 0.035,
  [Surface.Grass]: 0.07,
  [Surface.Water]: 0.35,
};

/** Rear grip left while the handbrake locks the wheels. */
const HANDBRAKE_GRIP = 0.6;
/** The most of a tyre's grip that engine and brakes may use. The rest keeps the car steerable. */
const TRACTION_LIMIT = 0.85;
/** Presses the car down, N per (m/s)². */
const DOWNFORCE = 0.9;
/** Fastest front wheel movement, rad/s. */
const STEER_RATE = 2.4;

export const WHEEL_COUNT = 4;

export interface Wheel {
  readonly x: number;
  readonly z: number;
  readonly front: boolean;
  /** Height of the axle above the vehicle origin. */
  y: number;
  /** Rolled angle, radians, growing when the car goes forward. */
  spin: number;
}

/** The simulated car: a rigid body on four ray-cast wheels. No graphics and no DOM, so tests can drive it. */
export class CarPhysics {
  readonly body: RigidBody;
  readonly wheels: readonly Wheel[];
  readonly drivetrain: Drivetrain;

  /** World velocity along the forward axis, m/s. */
  speed = 0;
  steerAngle = 0;
  wheelsOnGround = 0;
  braking = false;
  /** Multiplies the grip of every tyre: 1 on a dry road, less on a wet one. */
  weatherGrip = 1;
  /** True while the driver asks for nothing and the car stands. */
  idle = true;

  readonly #spec: CarSpec;
  readonly #world: World;
  readonly #controller: DynamicRayCastVehicleController;
  readonly #surfaceAt: (x: number, z: number) => Surface;
  readonly #pedals = new Pedals();
  readonly #surfaces: Surface[] = [Surface.Asphalt, Surface.Asphalt, Surface.Asphalt, Surface.Asphalt];
  readonly #mountY: number;
  #nextSurface = 0;

  readonly #probe: Cuboid;
  /** Middle of the lower body above the road. */
  readonly #middleY: number;
  readonly #probeRotation = new Quaternion();
  readonly #rotation = new Quaternion();
  readonly #velocity = new Vector3();
  readonly #forward = new Vector3();
  readonly #right = new Vector3();
  readonly #up = new Vector3();
  readonly #point = new Vector3();

  constructor(rapier: Rapier, world: World, spec: CarSpec, surfaceAt: (x: number, z: number) => Surface) {
    this.#spec = spec;
    this.#world = world;
    this.#surfaceAt = surfaceAt;
    this.drivetrain = new Drivetrain(spec.engine, spec.wheelRadius);

    this.body = world.createRigidBody(
      rapier.RigidBodyDesc.dynamic()
        .setCanSleep(false)
        .setCcdEnabled(true)
        .setAngularDamping(0.4)
        .setAdditionalMassProperties(spec.mass, { x: 0, y: spec.centerOfMassY, z: 0 }, spec.inertia, IDENTITY),
    );
    // Mass comes from the spec alone. Low friction lets the car slide along walls instead of sticking.
    const { halfWidth, halfLength, floor, shoulder, roof, cabin } = spec.body;
    const addBox = (hx: number, hy: number, hz: number, y: number, z: number): void => {
      world.createCollider(
        rapier.ColliderDesc.roundCuboid(hx - 0.08, hy - 0.08, hz - 0.08, 0.08)
          .setTranslation(0, y, z)
          .setDensity(0)
          .setFriction(0.25)
          .setRestitution(0.1)
          .setCollisionGroups(collisionGroups(CollisionGroup.Vehicle, 0xffff)),
        this.body,
      );
    };
    const lowerHalf = (shoulder - floor) / 2;
    this.#middleY = floor + lowerHalf;
    addBox(halfWidth, lowerHalf, halfLength, this.#middleY, 0);
    this.#probe = new rapier.Cuboid(halfWidth + 0.1, lowerHalf, halfLength + 0.1);
    // The cabin without the slope of its windows.
    const front = (cabin[0] + cabin[1]) / 2;
    const rear = (cabin[2] + cabin[3]) / 2;
    addBox(halfWidth * 0.8, (roof - shoulder) / 2, (front - rear) / 2, (roof + shoulder) / 2, -(front + rear) / 2);

    // The springs carry the car with the origin exactly on the road.
    const sag = G / (WHEEL_COUNT * spec.suspensionStiffness);
    const axleY = spec.wheelRadius;
    this.#mountY = axleY + spec.suspensionRest - sag;

    const { halfTrack, halfWheelbase } = spec;
    this.wheels = [
      { x: -halfTrack, z: -halfWheelbase, front: true, y: axleY, spin: 0 },
      { x: halfTrack, z: -halfWheelbase, front: true, y: axleY, spin: 0 },
      { x: -halfTrack, z: halfWheelbase, front: false, y: axleY, spin: 0 },
      { x: halfTrack, z: halfWheelbase, front: false, y: axleY, spin: 0 },
    ];
    this.#controller = world.createVehicleController(this.body);
    this.wheels.forEach((w, i) => {
      const c = this.#controller;
      // With the axle along +X a positive engine force pushes towards -Z, our forward.
      c.addWheel(
        { x: w.x, y: this.#mountY, z: w.z },
        { x: 0, y: -1, z: 0 },
        { x: 1, y: 0, z: 0 },
        spec.suspensionRest,
        spec.wheelRadius,
      );
      c.setWheelSuspensionStiffness(i, spec.suspensionStiffness);
      c.setWheelSuspensionCompression(i, spec.suspensionDamping);
      c.setWheelSuspensionRelaxation(i, spec.suspensionDamping);
      c.setWheelMaxSuspensionTravel(i, 0.2);
      c.setWheelMaxSuspensionForce(i, spec.mass * G * 3);
    });
  }

  reset(x: number, z: number, heading: number): void {
    const { body } = this;
    body.setTranslation({ x, y: 0, z }, true);
    body.setRotation(this.#rotation.setFromAxisAngle(UP, headingToYaw(heading)), true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.#pedals.reset();
    this.drivetrain.reset();
    this.speed = 0;
    this.steerAngle = 0;
    this.braking = false;
    this.idle = true;
    this.wheelsOnGround = WHEEL_COUNT;
    for (const w of this.wheels) w.y = this.#spec.wheelRadius;
    for (let i = 0; i < WHEEL_COUNT; i++) this.#sampleSurface(i, x, z);
  }

  /** True when the car would touch nothing there except the road. */
  isFree(x: number, z: number, heading: number): boolean {
    const { x: qx, y: qy, z: qz, w: qw } = this.#probeRotation.setFromAxisAngle(UP, headingToYaw(heading));
    let free = true;
    this.#world.intersectionsWithShape(
      { x, y: this.#middleY, z },
      { x: qx, y: qy, z: qz, w: qw },
      this.#probe,
      () => (free = false),
      undefined,
      collisionGroups(CollisionGroup.Vehicle, CollisionGroup.Building | CollisionGroup.Prop | CollisionGroup.Vehicle),
      undefined,
      this.body,
    );
    return free;
  }

  /** Call it before the physics step. */
  step(dt: number, input: DriveInput): void {
    const spec = this.#spec;
    const c = this.#controller;
    this.#readAxes();
    const lateral = this.#velocity.dot(this.#right);
    const pedals = this.#pedals.step(dt, input, this.speed);
    this.braking = pedals.brake > 0 && (input.brake > 0 || input.throttle > 0);
    this.idle = input.throttle === 0 && input.brake === 0 && Math.abs(this.speed) < 0.6;

    const position = this.body.translation();
    // One wheel per step is enough: each is asked 15 times a second.
    const s = this.#nextSurface;
    const wheel = this.wheels[s]!;
    this.#point.set(wheel.x, 0, wheel.z).applyQuaternion(this.#rotation).add(position);
    this.#sampleSurface(s, this.#point.x, this.#point.z);
    this.#nextSurface = (s + 1) % WHEEL_COUNT;

    const steerLimit = this.#steerLimit(lateral, input.steer);
    const steerTarget = clamp(input.steer, -1, 1) * steerLimit;
    this.steerAngle = approach(this.steerAngle, steerTarget, STEER_RATE * dt);

    const engine = this.drivetrain.step(dt, pedals.drive, this.speed, pedals.reverse);
    const driving = pedals.drive > 0 && pedals.brake === 0;
    let resistance = 0;

    this.wheels.forEach((w, i) => {
      const surface = this.#surfaces[i]!;
      const locked = input.handbrake && !w.front;
      const grip = spec.grip * this.weatherGrip * this.#surfaceGrip(surface) * (locked ? HANDBRAKE_GRIP : 1);
      const load = c.wheelIsInContact(i) ? (c.wheelSuspensionForce(i) ?? 0) : 0;
      const available = grip * load * TRACTION_LIMIT;
      const share = (w.front ? spec.frontDrive : 1 - spec.frontDrive) / 2;

      c.setWheelFrictionSlip(i, grip);
      c.setWheelSteering(i, w.front ? -this.steerAngle : 0);
      // Rapier ignores the brake of a wheel that has engine force.
      c.setWheelEngineForce(i, driving && !locked ? clamp(engine * share, -available, available) : 0);
      // The brake is an impulse per step, not a force.
      c.setWheelBrake(i, locked ? grip * load * dt : pedals.brake * available * dt);
      resistance += this.#surfaceDrag(surface) * load;
    });
    c.updateVehicle(dt, undefined, collisionGroups(CollisionGroup.Vehicle, CollisionGroup.Ground));

    this.wheelsOnGround = 0;
    for (let i = 0; i < WHEEL_COUNT; i++) if (c.wheelIsInContact(i)) this.wheelsOnGround++;
    if (!driving && this.wheelsOnGround > 0) resistance += Math.abs(engine);
    this.#applyDrag(dt, resistance);
    this.#moveWheels(dt, input.handbrake);
  }

  /** Call it after the physics step. */
  afterStep(): void {
    this.#readAxes();
  }

  /** World up of the car's roof: 1 upright, -1 on its back. */
  get uprightness(): number {
    return this.#up.y;
  }

  dispose(): void {
    this.#world.removeVehicleController(this.#controller);
    this.#world.removeRigidBody(this.body);
  }

  #readAxes(): void {
    this.#rotation.copy(this.body.rotation());
    this.#velocity.copy(this.body.linvel());
    this.#forward.set(0, 0, -1).applyQuaternion(this.#rotation);
    this.#right.set(1, 0, 0).applyQuaternion(this.#rotation);
    this.#up.set(0, 1, 0).applyQuaternion(this.#rotation);
    this.speed = this.#velocity.dot(this.#forward);
  }

  #surfaceGrip(surface: Surface): number {
    return 1 - (1 - SURFACE_GRIP[surface]) * this.#spec.roughness;
  }

  #surfaceDrag(surface: Surface): number {
    const asphalt = SURFACE_DRAG[Surface.Asphalt];
    return asphalt + (SURFACE_DRAG[surface] - asphalt) * this.#spec.roughness;
  }

  #sampleSurface(i: number, x: number, z: number): void {
    this.#surfaces[i] = this.#surfaceAt(x, z);
  }

  /** Full lock when slow, only as much as the tyres can hold when fast, more to catch a slide. */
  #steerLimit(lateral: number, steer: number): number {
    const { halfWheelbase, maxSteer, grip } = this.#spec;
    const v2 = this.speed * this.speed;
    if (v2 < 1) return maxSteer;
    const surface = (this.#surfaceGrip(this.#surfaces[0]!) + this.#surfaceGrip(this.#surfaces[1]!)) / 2;
    const hold = Math.atan((halfWheelbase * 2 * grip * this.weatherGrip * surface * G) / v2);
    const slide = Math.atan2(lateral, Math.abs(this.speed));
    const catching = this.speed > 0 && steer * slide > 0 ? Math.abs(slide) : 0;
    return Math.min(maxSteer, hold + catching);
  }

  /** Air and rolling resistance. Never pushes the car backwards. */
  #applyDrag(dt: number, resistance: number): void {
    const { mass, airDrag } = this.#spec;
    const v = this.#velocity;
    const speed = v.length();
    if (speed < 0.01) return;
    const force = Math.min(resistance + airDrag * speed * speed, (mass * speed) / dt);
    const k = (-force * dt) / speed;
    const down = this.wheelsOnGround > 0 ? -DOWNFORCE * this.speed * this.speed * dt : 0;
    const u = this.#up;
    this.body.applyImpulse(
      { x: v.x * k + u.x * down, y: v.y * k + u.y * down, z: v.z * k + u.z * down },
      true,
    );
  }

  #moveWheels(dt: number, handbrake: boolean): void {
    this.wheels.forEach((w, i) => {
      w.y = this.#mountY - (this.#controller.wheelSuspensionLength(i) ?? this.#spec.suspensionRest);
      if (!(handbrake && !w.front)) w.spin += (this.speed / this.#spec.wheelRadius) * dt;
    });
  }
}
