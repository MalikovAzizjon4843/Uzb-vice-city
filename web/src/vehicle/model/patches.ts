import type { BufferGeometry } from 'three';
import { clamp, mix, steps } from './curve';
import type { Detail } from './detail';
import type { Hull } from './hull';
import type { Patch, PatchKind } from './look';
import type { Finish, Point } from './parts';
import { CHROME, PAINT, PLASTIC, Part, Skin } from './parts';

const FINISH: Readonly<Record<PatchKind, Finish>> = {
  housing: { color: 0x101114, rough: 0.1, metal: 0 },
  head: { color: 0xc3ced6, rough: 0.06, metal: 0.45, part: Part.Head },
  tail: { color: 0x9c0a0a, rough: 0.14, metal: 0, part: Part.Tail },
  brake: { color: 0x7d0808, rough: 0.14, metal: 0, part: Part.Brake },
  reverse: { color: 0xd9dcdf, rough: 0.14, metal: 0, part: Part.Reverse },
  signal: { color: 0xd06a08, rough: 0.16, metal: 0, part: Part.Right },
  grille: { color: 0x08090a, rough: 0.5, metal: 0.2 },
  plastic: PLASTIC,
  chrome: CHROME,
  reflector: { color: 0x8a0d0d, rough: 0.3, metal: 0 },
  paint: PAINT,
};

const LAYERS: Partial<Record<PatchKind, 2 | 3>> = { chrome: 2, paint: 2, head: 3, tail: 3, brake: 3, reverse: 3, signal: 3 };

/** A point on the skin at one end. `q` is metres from the middle, positive on the right side of the car. */
export function endPoint(hull: Hull, end: 'front' | 'rear', q: number, y: number, lift: number): Point {
  const along = Math.abs(q);
  const u = end === 'front' ? along : hull.length - along;
  const e = hull.edge(u);
  const [x, py, z] = hull.wall(u, clamp(y, hull.low(e), hull.high(e) - 0.003), lift);
  return [q < 0 ? -x : x, py, z];
}

export function patchParts(hull: Hull, patches: readonly Patch[], detail: Detail): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  patches.forEach((patch, order) => {
    if ((patch.from ?? 0) > detail.level) return;
    // Later ones lie on earlier ones.
    const lift = patch.lift ?? 0.008 + order * 0.0007 + (detail.level === 0 ? 0.012 : detail.level === 1 ? 0.006 : 0);
    const finish = FINISH[patch.kind];
    const both = patch.q[0] >= 0 && patch.q[1] > 0 && patch.q[0] + patch.q[1] > 0;
    for (const side of both ? [1, -1] : [1]) {
      const skin = new Skin();
      if (patch.round && detail.level > 0) disc(skin, hull, patch, side, lift, detail);
      else sheet(skin, hull, patch, side, lift, detail);
      const own = patch.kind === 'signal' && side < 0 ? { ...finish, part: Part.Left } : finish;
      parts.push(...skin.finish({ ...own, layer: LAYERS[patch.kind] ?? 1 }, 0.9));
    }
  });
  return parts;
}

function sheet(skin: Skin, hull: Hull, patch: Patch, side: number, lift: number, detail: Detail): void {
  const { end, q: [q0, q1], y, outer = y } = patch;
  const size = Math.abs(q1 - q0);
  const n = detail.level === 2 ? Math.max(1, Math.ceil(size / 0.045)) : detail.level === 1 ? Math.max(1, Math.ceil(size / 0.2)) : 1;
  const m = detail.level === 2 ? Math.max(1, Math.ceil((y[1] - y[0]) / 0.07)) : 1;
  // `rim` closes the gap between the piece and the skin behind it.
  const at = (i: number, j: number, height = lift): Point => {
    const t = clamp(i, 0, n) / n, v = clamp(j, 0, m) / m;
    return endPoint(hull, end, side * mix(q0, q1, t), mix(mix(y[0], y[1], v), mix(outer[0], outer[1], v), t), height);
  };
  // Seen from outside, right of the car is on the left at the front and on the right at the rear.
  const isLeft = (end === 'front') === (side > 0);
  const turn = (i: number): number => (isLeft ? i : n - i);
  skin.grid(n, m, (i, j) => at(turn(i), j));
  if (detail.level < 2) return;
  const rim = (count: number, edge: (i: number, height: number) => Point): void => skin.grid(count, 1, (i, j) => edge(i, j === 0 ? -0.004 : lift));
  rim(n, (i, h) => at(turn(i), 0, h));
  rim(n, (i, h) => at(turn(n - i), m, h));
  rim(m, (i, h) => at(turn(n), i, h));
  rim(m, (i, h) => at(turn(0), m - i, h));
}

function disc(skin: Skin, hull: Hull, { end, q, y }: Patch, side: number, lift: number, detail: Detail): void {
  const n = detail.level === 2 ? 22 : 8;
  const cq = (q[0] + q[1]) / 2, cy = (y[0] + y[1]) / 2, rq = Math.abs(q[1] - q[0]) / 2, ry = (y[1] - y[0]) / 2;
  const at = (a: number, r: number, h: number): Point => endPoint(hull, end, side * cq + Math.cos(a) * rq * r, cy + Math.sin(a) * ry * r, h);
  const angles = steps(0, 2 * Math.PI, n);
  for (let i = 0; i < n; i++) {
    const [a, b] = end === 'front' ? [angles[i + 1]!, angles[i]!] : [angles[i]!, angles[i + 1]!];
    // Slightly domed, so that the lens catches the light.
    skin.triangle(at(0, 0, lift + 0.012), at(a, 0.72, lift + 0.008), at(b, 0.72, lift + 0.008));
    skin.quad(at(a, 0.72, lift + 0.008), at(a, 1, lift), at(b, 1, lift), at(b, 0.72, lift + 0.008));
    if (detail.level === 2) skin.quad(at(a, 1, lift), at(a, 1, -0.004), at(b, 1, -0.004), at(b, 1, lift));
  }
}

/** Strokes of the characters on the plates, in a box of 1 x 2. */
const GLYPHS: Readonly<Record<string, readonly (readonly [number, number, number, number])[]>> = {
  0: [[0, 0, 1, 0], [1, 0, 1, 2], [1, 2, 0, 2], [0, 2, 0, 0]],
  1: [[0.6, 0, 0.6, 2], [0.2, 1.6, 0.6, 2]],
  7: [[0, 2, 1, 2], [1, 2, 0.4, 0]],
  A: [[0, 0, 0.5, 2], [0.5, 2, 1, 0], [0.2, 0.7, 0.8, 0.7]],
  U: [[0, 2, 0, 0], [0, 0, 1, 0], [1, 0, 1, 2]],
  Z: [[0, 2, 1, 2], [1, 2, 0, 0], [0, 0, 1, 0]],
};
const NUMBER = '01A077UZ';
const PLATE = { width: 0.5, height: 0.115 };

/** A number that nobody can have: no place gives out this order of digits and letters. */
export function plateParts(hull: Hull, detail: Detail): BufferGeometry[] {
  if (detail.level === 0) return [];
  const parts: BufferGeometry[] = [];
  for (const end of ['front', 'rear'] as const) {
    const y = hull.look.plate[end];
    const { width, height } = PLATE;
    const out = end === 'front' ? -1 : 1;
    // In front of whatever stands out most behind it.
    const base = out * Math.max(...[-1, 0, 1].map((k) => out * endPoint(hull, end, 0, y + (k * height) / 2, 0.026)[2]));
    const sheetOf = (w: number, h: number, lift: number, finish: Finish): void => {
      const skin = new Skin();
      const z = base + out * lift;
      const c = (x: number, dy: number): Point => [x * out, y + dy, z];
      const b = (x: number, dy: number): Point => [x * out, y + dy, base - out * 0.05];
      skin.quad(c(-w, -h), c(w, -h), c(w, h), c(-w, h));
      skin.quad(b(-w, h), c(-w, h), c(w, h), b(w, h));
      skin.quad(c(-w, -h), b(-w, -h), b(w, -h), c(w, -h));
      skin.quad(b(-w, -h), c(-w, -h), c(-w, h), b(-w, h));
      skin.quad(c(w, -h), b(w, -h), b(w, h), c(w, h));
      parts.push(...skin.finish(finish, 0.5));
    };
    sheetOf(width / 2 + 0.012, height / 2 + 0.012, 0, { ...PLASTIC, layer: 1 });
    sheetOf(width / 2, height / 2, 0.004, { color: 0xe9eae6, rough: 0.45, metal: 0, layer: 2 });
    if (detail.level < 2) continue;
    const ink = new Skin();
    const step = (width - 0.05) / NUMBER.length;
    [...NUMBER].forEach((sign, k) => {
      const left = -width / 2 + 0.036 + k * step;
      for (const [ax, ay, bx, by] of GLYPHS[sign] ?? []) {
        const [x0, y0, x1, y1] = [ax * step * 0.62, ay * 0.034, bx * step * 0.62, by * 0.034];
        const n = Math.hypot(x1 - x0, y1 - y0), dx = ((x1 - x0) / n) * 0.0045, dy = ((y1 - y0) / n) * 0.0045;
        const at = (px: number, py: number): Point => [(left + px) * out, y - 0.034 + py, base + out * 0.0065];
        ink.quad(at(x0 - dx + dy, y0 - dy - dx), at(x1 + dx + dy, y1 + dy - dx), at(x1 + dx - dy, y1 + dy + dx), at(x0 - dx - dy, y0 - dy + dx));
      }
    });
    parts.push(...ink.finish({ color: 0x16181c, rough: 0.6, metal: 0, layer: 3 }));
  }
  return parts;
}
