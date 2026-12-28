import type { BufferGeometry } from 'three';
import { CylinderGeometry, LatheGeometry, Vector2 } from 'three';
import { steps } from './curve';
import type { Detail } from './detail';
import { Hull } from './hull';
import type { CarLook, WheelLook } from './look';
import type { Finish, Point } from './parts';
import { ALLOY, DARK_ALLOY, GAP, PLASTIC, RUBBER, Skin, join, part } from './parts';

/** Arms of a rim: from the hub to the edge, with angles as shares of one step around the wheel. */
interface Arm {
  readonly inner: readonly [from: number, to: number];
  readonly outer: readonly [from: number, to: number];
}
const PATTERNS: Readonly<Record<WheelLook['pattern'], { readonly count: number; readonly arms: readonly Arm[] }>> = {
  twin: { count: 5, arms: [{ inner: [0.14, 0.42], outer: [0.12, 0.3] }, { inner: [0.58, 0.86], outer: [0.7, 0.88] }] },
  cover: { count: 8, arms: [{ inner: [0.05, 0.95], outer: [0.22, 0.78] }] },
  block: { count: 6, arms: [{ inner: [0.18, 0.82], outer: [0.24, 0.76] }] },
  mesh: { count: 10, arms: [{ inner: [0.3, 0.7], outer: [0.08, 0.24] }, { inner: [0.3, 0.7], outer: [0.76, 0.92] }] },
  blade: { count: 7, arms: [{ inner: [0.2, 0.75], outer: [0.62, 0.98] }] },
};

/** The tyre stays this far behind the edge of its arch, metres. */
const BEHIND_ARCH = 0.012;

/** Distance from the middle of the car to a front wheel whose tyre ends just inside its arch. */
export function archTrack(look: CarLook): number {
  const hull = new Hull(look);
  const { radius, y, axles } = hull.arch();
  // The skin leans in towards the bonnet, so the upper part of the arch decides.
  const edges = steps(Math.PI * 0.2, Math.PI * 0.8, 12).map((a) => hull.side(axles[0] + Math.cos(a) * radius, y + Math.sin(a) * radius)[0]);
  return Math.min(...edges) - BEHIND_ARCH - look.wheel.width / 2;
}

/** One wheel with its middle at the origin. The side with the rim looks to +X. */
export function wheelGeometry(look: WheelLook, detail: Detail): BufferGeometry {
  const { radius: r, width, rim } = look;
  const h = width / 2, edge = r * rim;
  const fine = detail.level === 2;
  const around = fine ? 30 : detail.level === 1 ? 12 : 6;
  const parts: BufferGeometry[] = [];
  /** Points from the inside of the car outwards, turned about the axle. */
  const turned = (points: readonly (readonly [radius: number, out: number])[], finish: Finish): void => {
    parts.push(part(new LatheGeometry(points.map(([a, b]) => new Vector2(Math.max(a, 1e-4), b)), around).rotateZ(-Math.PI / 2), finish));
  };
  if (!fine) {
    const isFar = detail.level === 0;
    turned(isFar ? [[r, -h], [r, h], [edge, h]] : [[edge * 0.95, -h], [r - 0.02, -h], [r, -h + 0.03], [r, h - 0.03], [r - 0.02, h], [edge, h]], RUBBER);
    turned(isFar ? [[edge, h], [0, h]] : [[edge, h - 0.002], [edge * 0.86, h - 0.03], [0, h - 0.015]], look.dark ? DARK_ALLOY : ALLOY);
    return join(parts);
  }
  turned([[edge * 0.97, -h + 0.01], [r - 0.035, -h], [r - 0.008, -h + 0.018], [r, -h + 0.045], [r, h - 0.045], [r - 0.008, h - 0.018], [r - 0.035, h], [edge * 1.02, h - 0.008]], RUBBER);
  // The barrel, seen between the arms, and the back that closes it.
  const metal = look.dark ? DARK_ALLOY : ALLOY;
  turned([[edge * 1.02, h - 0.01], [edge * 0.98, h - 0.002], [edge * 0.94, h - 0.012], [edge * 0.9, h - 0.05]], metal);
  turned([[edge * 0.9, h - 0.05], [edge * 0.88, -h * 0.3]], PLASTIC);
  turned([[edge * 0.97, -h * 0.3], [0, -h * 0.3]], GAP);
  parts.push(part(new CylinderGeometry(edge * 0.72, edge * 0.72, 0.022, 28).rotateZ(Math.PI / 2).translate(-h * 0.1, 0, 0), { color: 0x8a8d91, rough: 0.35, metal: 0.9 }));

  const arms = new Skin();
  const { count, arms: shapes } = PATTERNS[look.pattern];
  const step = (Math.PI * 2) / count;
  const r0 = edge * 0.2, r1 = edge * 0.925;
  for (let i = 0; i < count; i++) {
    for (const { inner, outer } of shapes) {
      const n = 3;
      const face = (t: number, s: number, depth: number): Point => {
        const from = inner[0] + (outer[0] - inner[0]) * t, to = inner[1] + (outer[1] - inner[1]) * t;
        const a = (i + from + (to - from) * s) * step, radius = r0 + (r1 - r0) * t;
        // Dished: the hub lies deeper than the edge.
        return [h - 0.035 + 0.026 * t * t - depth, Math.sin(a) * radius, Math.cos(a) * radius];
      };
      const ts = steps(0, 1, n);
      for (let k = 0; k < n; k++) {
        const [a, b] = [ts[k]!, ts[k + 1]!];
        arms.quad(face(a, 0.12, 0), face(a, 0.88, 0), face(b, 0.88, 0), face(b, 0.12, 0));
        arms.quad(face(a, 0, 0.03), face(a, 0.12, 0), face(b, 0.12, 0), face(b, 0, 0.03));
        arms.quad(face(a, 0.88, 0), face(a, 1, 0.03), face(b, 1, 0.03), face(b, 0.88, 0));
      }
    }
  }
  parts.push(...arms.finish(metal, 0.5));
  turned([[edge * 0.24, h - 0.06], [edge * 0.24, h - 0.032], [edge * 0.13, h - 0.024], [0, h - 0.024]], metal);
  return join(parts);
}
