import type { BufferGeometry } from 'three';
import { BoxGeometry, CapsuleGeometry, CylinderGeometry, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Cabin } from './cabin';
import { clamp } from './curve';
import type { Finish } from './parts';
import { Skin, part } from './parts';

const TRIM: Finish = { color: 0x1c1e22, rough: 0.95, metal: 0 };
const SEAT: Finish = { color: 0x4a4541, rough: 0.9, metal: 0 };
const JACKET: Finish = { color: 0x2f3b4d, rough: 0.95, metal: 0 };
const SKIN: Finish = { color: 0x9a6a4c, rough: 0.8, metal: 0 };
const HAIR: Finish = { color: 0x14110f, rough: 0.9, metal: 0 };

/** Seats, wheel and driver, as far as they can be seen through the windows. The driver sits on the left. */
export function interiorParts(cabin: Cabin): BufferGeometry[] {
  const { shape } = cabin.look;
  const { shoulder, roof } = shape;
  const base = cabin.at(0), top = cabin.at(1);
  const parts: BufferGeometry[] = [];
  const add = (g: BufferGeometry, finish: Finish): void => void parts.push(part(g, finish));

  // An open tub: floor and walls seen from inside.
  const deep = shoulder - 0.42, high = shoulder - 0.02, w = base.w - 0.03, f0 = base.front - 0.12, f1 = base.rear + 0.06;
  const tub = new Skin();
  tub.quad([-w, deep, -f1], [w, deep, -f1], [w, deep, -f0], [-w, deep, -f0]);
  tub.quad([-w, deep, -f0], [w, deep, -f0], [w, high, -f0], [-w, high, -f0]);
  tub.quad([w, deep, -f1], [-w, deep, -f1], [-w, high, -f1], [w, high, -f1]);
  for (const side of [1, -1]) {
    const [a, b] = side > 0 ? [f0, f1] : [f1, f0];
    tub.quad([side * w, deep, -a], [side * w, deep, -b], [side * w, high, -b], [side * w, high, -a]);
  }
  parts.push(...tub.finish(TRIM, 0.3));

  // The driver's hips follow the windscreen, so that a head never touches it.
  const headY = Math.min(roof - 0.17, shoulder + 0.5);
  const hip = Math.min(base.front - 0.95, top.front - 0.12);
  const x = -w * 0.46;
  const backTop = Math.min(headY - 0.06, shoulder + 0.2);
  add(new RoundedBoxGeometry(w * 1.94, 0.2, 0.34, 1, 0.06).translate(0, shoulder - 0.05, -(base.front - 0.3)), TRIM);
  for (const side of [1, -1]) {
    const sx = side * w * 0.46;
    const seat = new RoundedBoxGeometry(w * 0.62, backTop - deep, 0.13, 1, 0.05).rotateX(0.2);
    add(seat.translate(sx, (backTop + deep) / 2, -(hip - 0.2)), SEAT);
    add(new RoundedBoxGeometry(w * 0.3, 0.16, 0.085, 1, 0.035).translate(sx, backTop + 0.1, -(hip - 0.31)), SEAT);
    add(new BoxGeometry(w * 0.6, 0.12, 0.45).translate(sx, deep + 0.1, -(hip + 0.02)), SEAT);
  }
  // A bench behind them when there is room.
  const bench = cabin.at(clamp((backTop + 0.1 - shoulder) / (roof - shoulder), 0, 1)).rear + 0.24;
  if (hip - bench > 0.75) {
    add(new RoundedBoxGeometry(w * 1.8, backTop - deep - 0.06, 0.14, 1, 0.05).rotateX(0.2).translate(0, (backTop + deep) / 2 - 0.03, -bench), SEAT);
    for (const k of [-0.5, 0.5]) add(new RoundedBoxGeometry(w * 0.3, 0.12, 0.08, 1, 0.03).translate(k * w, backTop + 0.04, -(bench - 0.08)), SEAT);
  }

  const wheelF = hip + 0.44, wheelY = shoulder + 0.045;
  add(new TorusGeometry(0.175, 0.016, 5, 18).rotateX(-0.42).translate(x, wheelY, -wheelF), TRIM);
  add(new BoxGeometry(0.33, 0.035, 0.02).rotateX(-0.42).translate(x, wheelY, -wheelF), TRIM);
  add(new CylinderGeometry(0.02, 0.02, 0.25, 6).rotateX(Math.PI / 2 - 0.42).translate(x, wheelY - 0.05, -wheelF - 0.11), TRIM);

  const chest = Math.min(headY - 0.3, shoulder + 0.18);
  add(new CapsuleGeometry(0.15, 0.3, 3, 10).scale(1.25, 1, 0.78).rotateX(0.14).translate(x, chest - 0.1, -(hip - 0.06)), JACKET);
  add(new CylinderGeometry(0.05, 0.06, 0.12, 8).translate(x, headY - 0.14, -(hip - 0.08)), SKIN);
  add(new SphereGeometry(0.098, 10, 8).scale(0.88, 1.16, 1).translate(x, headY, -(hip - 0.06)), SKIN);
  add(new SphereGeometry(0.105, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.92, 1.1, 1.05).rotateX(0.35).translate(x, headY + 0.018, -(hip - 0.072)), HAIR);
  for (const side of [1, -1]) {
    const from = new Vector3(x + side * 0.2, chest + 0.1, -(hip - 0.04));
    const elbow = new Vector3(x + side * 0.25, chest - 0.1, -(hip + 0.18));
    const hand = new Vector3(x + side * 0.165, wheelY + 0.03, -wheelF);
    add(limb(from, elbow, 0.05), JACKET);
    add(limb(elbow, hand, 0.042), JACKET);
    add(new SphereGeometry(0.045, 6, 4).translate(hand.x, hand.y, hand.z), SKIN);
  }
  return parts;
}

function limb(from: Vector3, to: Vector3, radius: number): BufferGeometry {
  const along = to.clone().sub(from);
  const g = new CapsuleGeometry(radius, along.length(), 2, 7);
  g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along.clone().normalize()));
  return g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
}
