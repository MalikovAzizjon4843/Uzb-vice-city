import type { RigidBody, World } from '@dimforge/rapier3d-compat';
import type { Rapier } from '../contracts/game';
import { CollisionGroup, collisionGroups } from '../contracts/game';
import { headingOf } from '../contracts/geo';
import type { TrafficEvent } from '../contracts/traffic';
import { CAR_TYPES } from './carTypes';
import type { Car, CarSim } from './cars';
import type { Box } from './overlap';
import { boxesTouch } from './overlap';

/** Only cars this close to the player can be hit, so only they need a body. */
const BODY_RANGE = 70;
const DROP_RANGE = 85;

export interface PlayerBox extends Box {
  readonly vx: number;
  readonly vz: number;
}

/**
 * Bodies of traffic cars. A driving car moves on rails. Just before something hits it, its body becomes
 * free, so that a crash pushes both cars instead of stopping the player like a wall.
 */
export class CarBodies {
  readonly #rapier: Rapier;
  readonly #world: World;
  readonly #sim: CarSim;
  readonly #emit: (event: TrafficEvent) => void;
  readonly #bodies = new Map<Car, RigidBody>();

  constructor(rapier: Rapier, world: World, sim: CarSim, emit: (event: TrafficEvent) => void) {
    this.#rapier = rapier;
    this.#world = world;
    this.#sim = sim;
    this.#emit = emit;
  }

  /** After the cars have moved, before the physics step. */
  beforeStep(player: PlayerBox, dt: number): void {
    for (const [car, body] of this.#bodies) {
      const far = Math.hypot(car.x - player.x, car.z - player.z) > DROP_RANGE;
      // A car that was hit keeps its body until it drives again, or it would hang in the air.
      if (!car.gone && !(far && car.mode === 'driving')) continue;
      this.#world.removeRigidBody(body);
      this.#bodies.delete(car);
    }
    const loose = this.#sim.cars.filter((c) => c.mode === 'loose' && c.speed > 1);
    for (const car of this.#sim.cars) {
      if (car.mode === 'loose' || Math.hypot(car.x - player.x, car.z - player.z) > BODY_RANGE) continue;
      const body = this.#bodies.get(car) ?? this.#create(car);
      const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
      const vx = fx * car.speed, vz = fz * car.speed;
      const box = boxOf(car);
      const closing = Math.hypot(player.vx - vx, player.vz - vz);
      const hitBy = loose.find((o) => {
        const v = this.#bodies.get(o)?.linvel();
        return v && boxesTouch(box, boxOf(o), 0.05 + Math.hypot(v.x - vx, v.z - vz) * dt * 1.5);
      });
      if (!hitBy && !boxesTouch(box, player, 0.05 + closing * dt * 1.5)) {
        if (body.bodyType() !== this.#rapier.RigidBodyType.KinematicPositionBased) {
          body.setBodyType(this.#rapier.RigidBodyType.KinematicPositionBased, true);
        }
        body.setNextKinematicTranslation({ x: car.now.x, y: 0, z: car.now.z });
        body.setNextKinematicRotation({ x: 0, y: car.now.qy, z: 0, w: car.now.qw });
        continue;
      }
      if (hitBy) this.#emit({ kind: 'crash', x: car.x, z: car.z, strength: Math.min(1, (hitBy.speed + car.speed) / 15) });
      this.#sim.knock(car);
      body.setBodyType(this.#rapier.RigidBodyType.Dynamic, true);
      body.setLinvel({ x: vx, y: 0, z: vz }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
  }

  /** After the physics step: cars that were hit go where the physics took them. */
  afterStep(): void {
    for (const [car, body] of this.#bodies) {
      if (car.mode !== 'loose') continue;
      const p = body.translation(), q = body.rotation(), v = body.linvel();
      Object.assign(car.now, { x: p.x, y: p.y, z: p.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w });
      car.x = p.x;
      car.z = p.z;
      car.heading = headingOf(-2 * (q.x * q.z + q.w * q.y), 2 * (q.x * q.x + q.y * q.y) - 1);
      car.speed = Math.hypot(v.x, v.y, v.z);
    }
  }

  dispose(): void {
    for (const body of this.#bodies.values()) this.#world.removeRigidBody(body);
    this.#bodies.clear();
  }

  #create(car: Car): RigidBody {
    const type = CAR_TYPES[car.type]!;
    const { RigidBodyDesc, ColliderDesc } = this.#rapier;
    const { now } = car;
    const body = this.#world.createRigidBody(
      RigidBodyDesc.kinematicPositionBased()
        .setTranslation(now.x, 0, now.z)
        .setRotation({ x: 0, y: now.qy, z: 0, w: now.qw })
        .setLinearDamping(0.1)
        .setAngularDamping(1.2)
        .setCcdEnabled(true),
    );
    const groups = collisionGroups(CollisionGroup.Vehicle, 0xffff);
    const box = (hy: number, hz: number, y: number, z: number, mass: number, clear = 0): void => {
      this.#world.createCollider(
        ColliderDesc.roundCuboid(type.halfWidth - 0.08 - clear, hy - 0.08, hz - 0.08, 0.08)
          .setTranslation(0, y, z)
          .setMass(mass)
          .setFriction(0.35)
          .setRestitution(0.1)
          .setCollisionGroups(groups),
        body,
      );
    };
    const waist = type.height * 0.6;
    // The lower box reaches the road: a car that was hit slides on it as if its wheels were locked.
    box(waist / 2, type.halfLength, waist / 2 + 0.01, 0, type.mass);
    box((type.height - waist) / 2, type.halfLength * 0.55, (type.height + waist) / 2, 0.2, type.mass * 0.05, 0.12);
    this.#bodies.set(car, body);
    return body;
  }
}

export function boxOf(car: Car): Box {
  const { halfLength, halfWidth } = CAR_TYPES[car.type]!;
  return { x: car.x, z: car.z, heading: car.heading, halfLength, halfWidth };
}
