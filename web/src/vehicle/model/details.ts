import type { BufferGeometry } from 'three';
import { BoxGeometry, CylinderGeometry, Matrix4, SphereGeometry, TorusGeometry } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Cabin } from './cabin';
import { mix, steps } from './curve';
import type { Detail } from './detail';
import type { Hull } from './hull';
import { sideLine } from './hull';
import type { Finish, Point } from './parts';
import { ALLOY, CHROME, DARK_ALLOY, GAP, GLOSS, PAINT, PLASTIC, RUBBER, Skin, part } from './parts';
import { endPoint } from './patches';

const HANDLES = { chrome: CHROME, paint: PAINT, plastic: PLASTIC };

function box(finish: Finish, sx: number, sy: number, sz: number, x: number, y: number, z: number, radius = 0): BufferGeometry {
  const g = radius > 0 ? new RoundedBoxGeometry(sx, sy, sz, 2, radius) : new BoxGeometry(sx, sy, sz);
  return part(g.translate(x, y, z), finish);
}

/** Door gaps, handles, mirrors, exhausts and whatever makes one model different from another. */
export function detailParts(hull: Hull, cabin: Cabin, detail: Detail): BufferGeometry[] {
  if (detail.level === 0) return [];
  const { look } = hull;
  const { shape } = look;
  const { halfWidth: w, halfLength: l, shoulder, floor } = shape;
  const parts: BufferGeometry[] = [];
  const fine = detail.level === 2;

  const top = (f: number): number => hull.high(hull.edge(hull.along(f))) - 0.004;
  const low = (f: number): number => hull.low(hull.edge(hull.along(f))) + 0.1;
  const width = fine ? 0.009 : 0.014;
  for (const f of look.doors) parts.push(...sideLine(hull, [[f, top(f)], [f - 0.015, mix(low(f), top(f), 0.45)], [f + 0.03, low(f)]], width, GAP));
  const first = look.doors[0], last = look.doors.at(-1);
  if (first !== undefined && last !== undefined) parts.push(...sideLine(hull, [[first + 0.03, low(first)], [last + 0.03, low(last)]], width, GAP));
  look.doors.slice(1).forEach((f) => {
    const y = top(f) - 0.115;
    for (const side of [1, -1]) {
      const [x, , z] = hull.side(f + 0.13, y, 0.012);
      parts.push(box(HANDLES[look.handles], 0.034, 0.026, 0.17, side * (x + 0.008), y, z, fine ? 0.009 : 0));
    }
  });

  // Mirrors stand on the door just behind the windscreen.
  const [mx, , mz] = cabin.point(2.06, 0.16);
  for (const side of [1, -1]) {
    const x = side * (mx + 0.115), y = shoulder + 0.1;
    const shell = fine ? new SphereGeometry(1, 14, 9) : new SphereGeometry(1, 6, 4);
    parts.push(part(shell.scale(0.105, 0.072, 0.062).translate(x, y, mz - 0.01), PAINT));
    parts.push(box(PLASTIC, 0.1, 0.022, 0.04, side * (mx + 0.03), y - 0.045, mz));
    if (fine) parts.push(part(new CylinderGeometry(1, 1, 0.012, 16).rotateX(Math.PI / 2).scale(0.086, 0.056, 1).translate(x, y, mz + 0.047), { color: 0x9fb0bd, rough: 0.04, metal: 1 }));
  }

  if (fine) parts.push(...lids(hull));
  for (const [x, y, radius] of look.exhausts) {
    const z = endPoint(hull, 'rear', x, Math.max(y, 0.3), 0)[2];
    const pipe = new CylinderGeometry(radius, radius, 0.16, fine ? 18 : 6, 1, true).rotateX(Math.PI / 2).translate(x, y, z - 0.055);
    parts.push(part(pipe, CHROME), part(new CylinderGeometry(radius * 0.86, radius * 0.86, 0.1, fine ? 18 : 6).rotateX(Math.PI / 2).translate(x, y, z - 0.045), GAP));
  }

  for (const extra of look.extras) {
    const { front, rear, w: roofWidth } = cabin.at(1);
    if (extra === 'rails') {
      for (const side of [1, -1]) {
        const x = side * (roofWidth - 0.1), length = front - rear - 0.35, z = -(front + rear) / 2;
        parts.push(box(ALLOY, 0.035, 0.03, length, x, shape.roof + 0.035, z, fine ? 0.012 : 0));
        for (const k of [-0.48, 0, 0.48]) parts.push(box(PLASTIC, 0.03, 0.045, 0.08, x, shape.roof + 0.012, z + k * length));
      }
      for (const k of [-0.3, 0.25]) parts.push(box(PLASTIC, roofWidth * 2 - 0.2, 0.022, 0.05, 0, shape.roof + 0.05, -(front + rear) / 2 + k * (front - rear)));
    } else if (extra === 'wing') {
      const y = shoulder + 0.2, z = l - 0.2;
      const blade = new Skin();
      const n = 10;
      const ribs = steps(-w * 0.88, w * 0.88, n);
      // A thin section that is thicker in front and rises to the rear.
      const section: readonly (readonly [number, number])[] = [[-0.15, 0], [-0.1, 0.028], [0.06, 0.046], [0.15, 0.05], [0.15, 0.036], [0, 0.002], [-0.15, 0]];
      blade.grid(n, section.length - 1, (i, j) => [ribs[n - i]!, y + section[j]![1] - 0.05 * (ribs[n - i]! / w) ** 4, z + section[j]![0]]);
      parts.push(...blade.finish(PAINT, 0.6));
      for (const side of [1, -1]) {
        parts.push(box(PLASTIC, 0.012, 0.09, 0.27, side * w * 0.885, y - 0.03, z, 0));
        const foot = new BoxGeometry(0.03, 0.26, 0.13);
        foot.applyMatrix4(new Matrix4().makeShear(0, 0, 0, 0.25, 0, 0));
        parts.push(part(foot.translate(side * w * 0.5, y - 0.11, z), PLASTIC));
      }
    } else if (extra === 'lip') {
      const strip = new Skin();
      const xs = steps(-w * 0.84, w * 0.84, 12);
      const at = (x: number, dz: number, dy: number): Point => {
        const z = endPoint(hull, 'rear', x, shoulder, 0)[2];
        return [x, hull.deck(-l + 0.12) - 0.02 - 0.03 * (x / w) ** 4 + dy, z + dz];
      };
      const section: readonly (readonly [number, number])[] = [[-0.26, 0.0], [-0.12, 0.022], [0.012, 0.062], [0.015, 0.045], [-0.03, -0.03]];
      strip.grid(12, section.length - 1, (i, j) => at(xs[12 - i]!, section[j]![0], section[j]![1]));
      parts.push(...strip.finish(PAINT, 0.6));
    } else if (extra === 'roofSpoiler') {
      const z = -rear;
      const blade = new Skin();
      const xs = steps(-roofWidth * 0.94, roofWidth * 0.94, 8);
      const section: readonly (readonly [number, number])[] = [[-0.2, -0.012], [0, 0.012], [0.13, 0.0], [0.13, -0.022], [-0.03, -0.075]];
      blade.grid(8, section.length - 1, (i, j) => [xs[8 - i]!, shape.roof - 0.02 + section[j]![1] - 0.035 * (xs[8 - i]! / roofWidth) ** 2, z + section[j]![0]]);
      parts.push(...blade.finish(PAINT, 0.6));
      if (fine) parts.push(box({ color: 0x8a0d0d, rough: 0.14, metal: 0, part: 4 }, 0.26, 0.014, 0.01, 0, shape.roof - 0.031, z + 0.131));
    } else if (extra === 'spareWheel') {
      const z = endPoint(hull, 'rear', 0.05, shoulder - 0.1, 0)[2] + 0.1, y = shoulder - 0.06;
      const r = look.wheel.radius * 0.93;
      parts.push(part(new TorusGeometry(r - 0.09, 0.09, fine ? 8 : 4, fine ? 26 : 8).translate(0.12, y, z), RUBBER));
      parts.push(part(new CylinderGeometry(r - 0.1, r - 0.1, 0.13, fine ? 26 : 8).rotateX(Math.PI / 2).translate(0.12, y, z), PAINT));
      parts.push(part(new CylinderGeometry(r * 0.3, r * 0.34, 0.17, fine ? 18 : 6).rotateX(Math.PI / 2).translate(0.12, y, z), DARK_ALLOY));
    } else if (extra === 'steps') {
      const length = 2 * look.wheel.halfWheelbase - 2 * hull.arch().radius - 0.12;
      for (const side of [1, -1]) parts.push(box(PLASTIC, 0.16, 0.05, length, side * (w - 0.05), floor + 0.0, 0, fine ? 0.02 : 0));
    } else if (extra === 'intakes') {
      // A dark scoop in front of the rear wheel.
      const f = -look.wheel.halfWheelbase + hull.arch().radius + 0.1;
      const scoop = new Skin();
      const y0 = floor + 0.2, y1 = shoulder - 0.14;
      scoop.grid(4, 3, (i, j) => {
        const t = j / 3, y = mix(y0, y1, t);
        return hull.side(f + 0.24 * (1 - i / 4) * (0.35 + 0.65 * t) + 0.02 * t, y, 0.004);
      });
      parts.push(...scoop.mirror().finish(GLOSS));
      parts.push(...sideLine(hull, [[f - 0.01, y0 - 0.02], [f, y1 + 0.02], [f + 0.28, y1 + 0.02]], 0.03, PAINT, 0.012));
    } else if (extra === 'splitter') {
      const lip = new Skin();
      const n = 14;
      const span = steps(-w * 0.95, w * 0.95, n);
      lip.grid(n, 2, (i, j) => {
        const q = span[i]!;
        const [x, , z] = endPoint(hull, 'front', q, floor + 0.05, j === 2 ? -0.1 : 0.035);
        return [x, floor - 0.035 + (j === 0 ? 0 : 0.022), z];
      });
      parts.push(...lip.finish(PLASTIC));
    } else if (extra === 'aerial') {
      const fin = new SphereGeometry(1, fine ? 10 : 5, fine ? 6 : 4).scale(0.016, 0.036, 0.08).translate(0, shape.roof, -(rear + 0.2));
      parts.push(part(fin, PLASTIC));
    } else if (extra === 'wiper' && fine) {
      const [, y0, z0] = cabin.point(4.9, (look.cabin.rearGlass ?? look.cabin.glass)[0] + 0.03, 0.02);
      const [, y1, z1] = cabin.point(4.9, (look.cabin.rearGlass ?? look.cabin.glass)[0] + 0.12, 0.022);
      const arm = new Skin();
      arm.quad([0.0, y0 - 0.012, z0], [0.36, y1 - 0.01, z1], [0.36, y1 + 0.008, z1], [0, y0 + 0.012, z0]);
      parts.push(...arm.finish(GAP));
    }
  }
  return parts;
}

/** Gaps of the bonnet and the boot lid, a small badge, and wipers under the windscreen. */
function lids(hull: Hull): BufferGeometry[] {
  const { shape, lids: { front, rear }, plan } = hull.look;
  const gaps = new Skin();
  const { halfWidth: w, halfLength: l } = shape;
  const strip = (at: (t: number, s: 1 | -1) => Point, n: number, flip: boolean): void => {
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [at(i / n, -1), at((i + 1) / n, -1), at((i + 1) / n, 1), at(i / n, 1)];
      if (flip) gaps.quad(a, b, c, d);
      else gaps.quad(d, c, b, a);
    }
  };
  // Along both edges of the bonnet and of the boot, on top.
  const lengthways = (from: number, to: number, k: number): void => {
    for (const side of [1, -1]) {
      strip((t, s) => {
        const [x, y, z] = hull.top(hull.along(mix(from, to, t)), k + s * 0.0045);
        return [side * x, y + 0.002, z];
      }, 14, side < 0);
    }
  };
  if (front !== null) lengthways(shape.cabin[0] - 0.05, l - plan.front[1] - 0.02, 0.14);
  if (shape.cabin[3] + l > 0.35) lengthways(shape.cabin[3] + 0.05, -l + plan.rear[1] + 0.02, 0.14);
  // Across the bumpers.
  const across = (end: 'front' | 'rear', y: number): void => {
    const reach = w - 0.02;
    strip((t, s) => endPoint(hull, end, mix(-reach, reach, t), y + s * 0.0045, 0.0028), 26, end === 'rear');
  };
  if (front !== null) across('front', front);
  if (rear !== null) across('rear', rear);
  const parts = gaps.finish({ ...GAP, layer: 1 });
  for (const [end, y] of [['front', shape.nose - 0.075], ['rear', shape.shoulder - 0.12]] as const) {
    const [, , z] = endPoint(hull, end, 0, y, 0.006);
    // A bird's wings: two bent strokes.
    for (const side of [1, -1]) {
      const feather = new BoxGeometry(0.062, 0.014, 0.012).rotateZ(side * 0.42).translate(side * 0.03, y + 0.004, z);
      const lower = new BoxGeometry(0.036, 0.011, 0.012).rotateZ(side * 0.42).translate(side * 0.017, y - 0.016, z);
      parts.push(part(feather, CHROME), part(lower, CHROME));
    }
  }
  return parts;
}
