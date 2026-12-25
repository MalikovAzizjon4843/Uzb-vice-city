import type { Scene } from 'three';
import {
  BufferAttribute, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, RingGeometry,
} from 'three';
import { headingOf } from '../contracts/geo';
import type { RideStop } from '../contracts/taxi';
import type { VehicleState } from '../contracts/vehicle';
import { box, merge, part } from '../traffic/shapes';
import type { DrawnWalker } from '../traffic/walkerView';
import { WalkerView } from '../traffic/walkerView';
import type { WalkerPose } from '../traffic/walkers';
import { PASSENGERS } from './passengers';
import { BOARDING_SECONDS, STOP_RADIUS } from './shift';
import type { Phase } from './shift';

const PICKUP_COLOR = 0xffc21a;
const DROPOFF_COLOR = 0x4ade80;
/** After the traffic's road paint, see docs/spec.md. */
const RING_ORDER = -5;
const BEAM_HEIGHT = 26;
/** The light shows the way from afar and gets out of the view close by, at these distances in metres. */
const BEAM_OPACITY = 0.45;
const BEAM_NEAR = 12;
const BEAM_FAR = 90;
/** Metres from the stop to where the passenger waits: over the kerb, on the pavement. */
const TO_PAVEMENT = 2.9;
/** From the middle of the car to its right door. */
const TO_DOOR = 1.25;

/** The ring and the light at a stop, the passenger and the sign on the roof. At most five draw calls. */
export class TaxiView {
  readonly #root = new Group();
  readonly #ringMaterial = new MeshBasicMaterial({ depthTest: false, depthWrite: false });
  readonly #beamMaterial = new MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide,
  });
  readonly #signMaterial = new MeshLambertMaterial({ vertexColors: true, emissive: 0x332600 });
  readonly #ring = new Mesh(new RingGeometry(STOP_RADIUS * 0.42, STOP_RADIUS * 0.5, 40).rotateX(-Math.PI / 2), this.#ringMaterial);
  readonly #beam = new Mesh(beamGeometry(), this.#beamMaterial);
  readonly #sign = new Mesh(signGeometry(), this.#signMaterial);
  readonly #people: WalkerView;
  readonly #person: { before: WalkerPose; now: WalkerPose; look: DrawnWalker['look']; vx: number; vz: number };
  /** Where the passenger got out, for the walk to the pavement. */
  #exit: { readonly x: number; readonly z: number; readonly to: RideStop & Side; walked: number } | null = null;
  #time = 0;

  constructor(scene: Scene) {
    this.#ring.renderOrder = RING_ORDER;
    this.#root.add(this.#ring, this.#beam);
    this.#sign.castShadow = true;
    this.#root.visible = this.#sign.visible = false;
    scene.add(this.#root, this.#sign);
    this.#people = new WalkerView(scene, 1);
    const pose: WalkerPose = { x: 0, z: 0, heading: 0, stride: 0, fall: 0 };
    this.#person = { before: pose, now: pose, look: [...PASSENGERS.values()][0]!, vx: 0, vz: 0 };
  }

  /** `dt` is simulated time and may be 0. */
  update(dt: number, phase: Phase, car: VehicleState): void {
    this.#time += dt;
    this.#sign.visible = phase.kind !== 'off';
    this.#sign.quaternion.copy(car.quaternion);
    this.#sign.position.copy(car.roofTop).applyQuaternion(car.quaternion).add(car.position);

    const planned = 'planned' in phase && phase.kind !== 'offer' ? phase.planned : null;
    const stop = planned && (phase.kind === 'ride' ? planned.order.dropoff : planned.order.pickup);
    this.#root.visible = stop !== null;
    if (stop) {
      this.#root.position.set(stop.x, 0, stop.z);
      const pulse = 1 + 0.05 * Math.sin(this.#time * 4);
      this.#ring.scale.set(pulse, 1, pulse);
      const color = phase.kind === 'ride' ? DROPOFF_COLOR : PICKUP_COLOR;
      this.#ringMaterial.color.set(color);
      this.#beamMaterial.color.set(color);
      const distance = Math.hypot(stop.x - car.position.x, stop.z - car.position.z);
      const share = Math.min(1, Math.max(0, (distance - BEAM_NEAR) / (BEAM_FAR - BEAM_NEAR)));
      this.#beamMaterial.opacity = BEAM_OPACITY * (0.2 + 0.8 * share);
    }
    this.#people.update(this.#placePerson(dt, phase, car) ? [this.#person] : [], 1);
  }

  #placePerson(dt: number, phase: Phase, car: VehicleState): boolean {
    const door = { x: car.position.x + Math.cos(car.heading) * TO_DOOR, z: car.position.z + Math.sin(car.heading) * TO_DOOR };
    if (phase.kind === 'pickup' || phase.kind === 'boarding') {
      const { order, toPickup } = phase.planned;
      const home = pavementAt(order.pickup, toPickup.side);
      this.#person.look = PASSENGERS.get(order.passenger) ?? this.#person.look;
      // The nearer the end, the closer to the door.
      this.#walk(home, door, phase.kind === 'boarding' ? 1 - phase.left / BOARDING_SECONDS : 0, dt);
      return true;
    }
    if (phase.kind === 'ride') {
      this.#exit = { ...door, to: { ...phase.planned.order.dropoff, side: phase.planned.toDropoff.side }, walked: 0 };
      return false;
    }
    if (phase.kind !== 'receipt' || !this.#exit) {
      this.#exit = null;
      return false;
    }
    this.#exit.walked += dt;
    // An abandoned ride ends anywhere, so the passenger just stays next to the car.
    const exit = this.#exit;
    const to = phase.report.outcome === 'completed' ? pavementAt(exit.to, exit.to.side) : exit;
    this.#walk(exit, to, Math.min(1, exit.walked / BOARDING_SECONDS), dt);
    return true;
  }

  /** Puts the passenger between two places, `share` of the way along, and faces them the way they go. */
  #walk(from: Place, to: Place, share: number, dt: number): void {
    const dx = to.x - from.x, dz = to.z - from.z;
    const moving = share > 0 && share < 1 && Math.hypot(dx, dz) > 0.1;
    const { now } = this.#person;
    const speed = moving ? Math.hypot(dx, dz) / BOARDING_SECONDS : 0;
    now.x = from.x + dx * share;
    now.z = from.z + dz * share;
    if (Math.hypot(dx, dz) > 0.1) now.heading = headingOf(dx, dz);
    now.stride += speed * dt * 4;
    this.#person.vx = speed;
  }

  dispose(): void {
    this.#people.dispose();
    this.#root.removeFromParent();
    this.#sign.removeFromParent();
    for (const mesh of [this.#ring, this.#beam, this.#sign]) mesh.geometry.dispose();
    for (const material of [this.#ringMaterial, this.#beamMaterial, this.#signMaterial]) material.dispose();
  }
}

interface Place {
  readonly x: number;
  readonly z: number;
}
/** Unit direction from the road to its right-hand pavement. */
interface Side {
  readonly side: Place;
}

function pavementAt({ x, z }: Place, side: Place): Place {
  return { x: x + side.x * TO_PAVEMENT, z: z + side.z * TO_PAVEMENT };
}

/** An open tube that fades out towards the top. */
function beamGeometry(): CylinderGeometry {
  const radius = STOP_RADIUS * 0.46;
  const g = new CylinderGeometry(radius, radius, BEAM_HEIGHT, 24, 1, true);
  g.translate(0, BEAM_HEIGHT / 2, 0);
  const p = g.getAttribute('position');
  const colors = new Float32Array(p.count * 4).fill(1);
  for (let i = 0; i < p.count; i++) colors[i * 4 + 3] = 1 - p.getY(i) / BEAM_HEIGHT;
  g.setAttribute('color', new BufferAttribute(colors, 4));
  return g;
}

/** A yellow lamp with a chequered band, standing on y = 0. */
function signGeometry(): ReturnType<typeof merge> {
  const parts = [
    part(box(0.62, 0.05, 0.22, 0, 0.025, 0), 0x15181d),
    part(box(0.56, 0.17, 0.17, 0, 0.135, 0), 0xffc21a),
  ];
  const squares = 8, size = 0.56 / squares;
  for (let i = 0; i < squares; i++) {
    const row = i % 2;
    parts.push(part(box(size, size * 0.5, 0.18, -0.28 + size * (i + 0.5), 0.12 + row * size * 0.5, 0), 0x15181d));
  }
  return merge(parts);
}
