import type { Road } from '../../contracts/block';
import { NO_NODE, isDrivable } from '../../contracts/block';
import type { FlatPoints } from '../../contracts/geo';
import { BLOCK_SIZE } from '../../contracts/units';
import { distanceToSegment } from './polygon';

/**
 * The map draws a bend as a few straight pieces, so lane lines, kerbs and the edge of a street would break at each of
 * its points. Here streets become curves. Where three or more meet, at a dead end and on the block border the end stays
 * where it is, so everything still fits together, and next to the border the direction stays too.
 */

/** How far a bend spreads, in metres to each side. */
const SPREAD = 5;
/** No point moves farther than about this, so a street never leaves its place on the map. */
const MOST = 1;
const STEP = 1;
/** How far the curve that is drawn may be from the real one. Straight pieces keep their two ends. */
const TOLERANCE = 0.008;
/** Cosine from which one street goes on in another at a node. Sharper than this is a corner, not a bend. */
const GOES_ON = 0.6;

export function roundBends(roads: readonly Road[]): Road[] {
  const smooth = new Map<Road, FlatPoints>();
  for (const chain of chainsOf(roads.filter((r) => isDrivable(r.class)))) {
    const lines = roundChain(chain);
    chain.forEach(({ road, forward }, i) => smooth.set(road, forward ? lines[i]! : reversed(lines[i]!)));
  }
  return roads.map((road) => {
    const points = smooth.get(road);
    return points ? { ...road, points } : road;
  });
}

interface Link {
  readonly road: Road;
  /** Whether the chain runs along the points of the road. */
  readonly forward: boolean;
}

/** Streets that go on in each other, where nothing else meets them. */
function chainsOf(roads: readonly Road[]): Link[][] {
  const at = new Map<number, Road[]>();
  for (const road of roads) for (const n of [road.startNode, road.endNode]) if (n !== NO_NODE) at.set(n, [...(at.get(n) ?? []), road]);
  const next = ({ road, forward }: Link): Link | null => {
    const node = forward ? road.endNode : road.startNode;
    const here = at.get(node);
    if (!here || here.length !== 2 || here[0] === here[1]) return null;
    const other = here[0] === road ? here[1]! : here[0]!;
    const link = { road: other, forward: other.startNode === node };
    const a = directionAt({ road, forward }, true), b = directionAt(link, false);
    return a[0] * b[0] + a[1] * b[1] > GOES_ON ? link : null;
  };
  const done = new Set<Road>();
  const chains: Link[][] = [];
  for (const road of roads) {
    if (done.has(road)) continue;
    done.add(road);
    const grow = (from: Link): Link[] => {
      const out: Link[] = [];
      for (let link = next(from); link && !done.has(link.road); link = next(link)) {
        done.add(link.road);
        out.push(link);
      }
      return out;
    };
    const after = grow({ road, forward: true });
    const before = grow({ road, forward: false }).map((l) => ({ road: l.road, forward: !l.forward })).reverse();
    chains.push([...before, { road, forward: true }, ...after]);
  }
  return chains;
}

function directionAt({ road, forward }: Link, atEnd: boolean): readonly [number, number] {
  const p = forward ? road.points : reversed(road.points), i = atEnd ? p.length - 4 : 0;
  const dx = p[i + 2]! - p[i]!, dz = p[i + 3]! - p[i + 1]!, length = Math.hypot(dx, dz) || 1;
  return [dx / length, dz / length];
}

function roundChain(chain: readonly Link[]): FlatPoints[] {
  const lines = chain.map(({ road, forward }) => (forward ? road.points : reversed(road.points)));
  if (lines.every((p) => p.length === 4) && lines.length === 1) return lines;

  const xs: number[] = [], zs: number[] = [], along: number[] = [];
  /** Points that stay: the ends, and corners. No bend reaches past them. */
  const fixed: number[] = [0];
  let before: readonly [number, number] | null = null;
  /** Which of the points above each street starts and ends with. */
  const ends: number[] = [0];
  let total = 0;
  for (const p of lines) {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i]!, az = p[i + 1]!, dx = p[i + 2]! - ax, dz = p[i + 3]! - az, length = Math.hypot(dx, dz);
      if (length < 1e-6) continue;
      if (before && (dx * before[0] + dz * before[1]) / length < GOES_ON) fixed.push(xs.length - 1);
      before = [dx / length, dz / length];
      const steps = Math.max(1, Math.ceil(length / STEP));
      for (let k = xs.length === 0 ? 0 : 1; k <= steps; k++) {
        const t = k / steps;
        xs.push(ax + dx * t);
        zs.push(az + dz * t);
        along.push(total + length * t);
      }
      total += length;
    }
    ends.push(xs.length - 1);
  }
  const last = xs.length - 1;
  fixed.push(last);
  const isCut = (i: number): boolean => xs[i]! <= 0 || zs[i]! <= 0 || xs[i]! >= BLOCK_SIZE || zs[i]! >= BLOCK_SIZE;
  const cutAtStart = isCut(0), cutAtEnd = isCut(last);

  const outX = [...xs], outZ = [...zs];
  for (let i = 1, piece = 1; i < last; i++) {
    const s = along[i]!;
    while (fixed[piece]! < i) piece++;
    // As far to the one side as to the other, so an end stays in its place and a straight street stays straight.
    const reach = Math.min(SPREAD * 2, s - along[fixed[piece - 1]!]!, along[fixed[piece]!]! - s);
    let x = 0, z = 0, sum = 0;
    const add = (k: number): void => {
      const d = Math.abs(along[k]! - s);
      // Points are not evenly spaced: each counts for the length around it.
      const share = (along[Math.min(last, k + 1)]! - along[Math.max(0, k - 1)]!) / 2;
      const w = share * Math.max(0, 1 - (d / (reach + STEP * 0.5)) ** 2) ** 2;
      x += (xs[k]! - xs[i]!) * w;
      z += (zs[k]! - zs[i]!) * w;
      sum += w;
    };
    for (let k = i; k >= 0 && s - along[k]! <= reach; k--) add(k);
    for (let k = i + 1; k <= last && along[k]! - s <= reach; k++) add(k);
    if (sum === 0) continue;
    x /= sum;
    z /= sum;
    const fade = (cutAtStart ? ramp(s / (SPREAD * 3)) : 1) * (cutAtEnd ? ramp((total - s) / (SPREAD * 3)) : 1);
    // Only for sharp bends: what is held back leaves a part of the break.
    const scale = fade / (1 + (Math.hypot(x, z) / MOST) ** 6) ** (1 / 6);
    outX[i] = xs[i]! + x * scale;
    outZ[i] = zs[i]! + z * scale;
  }
  return lines.map((_, i) => simplify(outX, outZ, ends[i]!, ends[i + 1]!));
}

const ramp = (t: number): number => {
  const v = Math.min(1, Math.max(0, t));
  return v * v * (3 - 2 * v);
};

/** Leaves out points that lie on the line between others. */
function simplify(xs: readonly number[], zs: readonly number[], from: number, to: number): number[] {
  const kept = [from, to];
  const split = (a: number, b: number): void => {
    let worst = TOLERANCE, at = -1;
    for (let i = a + 1; i < b; i++) {
      const { distance } = distanceToSegment(xs[i]!, zs[i]!, xs[a]!, zs[a]!, xs[b]!, zs[b]!);
      if (distance > worst) {
        worst = distance;
        at = i;
      }
    }
    if (at < 0) return;
    kept.push(at);
    split(a, at);
    split(at, b);
  };
  split(from, to);
  return kept.sort((a, b) => a - b).flatMap((i) => [xs[i]!, zs[i]!]);
}

function reversed(p: FlatPoints): number[] {
  const out: number[] = [];
  for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i]!, p[i + 1]!);
  return out;
}
