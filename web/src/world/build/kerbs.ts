import type { MapPoint, Road } from '../../contracts/block';
import { PointKind, isDrivable } from '../../contracts/block';
import { BLOCK_SIZE } from '../../contracts/units';
import { Ground, KERB_WIDTH, hasPavement } from './ground';
import { Path } from './markings';
import type { Rgb } from './meshWriter';
import { MeshWriter } from './meshWriter';
import type { MeshData } from './payload';
import { KERB_CELLS } from './payload';
import { RoadGrid } from './streetside';

/**
 * Kerb stones that rise from the ground, for close to the player. Farther away the painted ones in ground.ts do. Cars roll
 * over them: they have no colliders.
 */

const HEIGHT = 0.13;
const STONE: Rgb = 0xc4c0b6;
const STEP = 1;
/** One mesh piece is never longer, so that it belongs to one cell. */
const PIECE = 32;
const MIN_LENGTH = 1.2;
/** Pedestrian crossings have no step. */
const CROSSING_HALF = 2;

export function buildKerbs(roads: readonly Road[], points: readonly MapPoint[]): (MeshData | null)[] {
  const cells = Array.from({ length: KERB_CELLS ** 2 }, () => new MeshWriter(true));
  const grid = new RoadGrid(roads.filter((r) => isDrivable(r.class)));
  const crossings = points.filter((p) => p.kind === PointKind.Crossing);
  for (const road of roads) {
    if (!hasPavement(road)) continue;
    const path = new Path(road.points);
    if (path.total < MIN_LENGTH) continue;
    const half = road.width / 2;
    for (const side of [1, -1] as const) {
      const offset = side * (half + KERB_WIDTH / 2);
      const steps = Math.ceil(path.total / STEP);
      const at = (i: number): number => (path.total * i) / steps;
      const isThere = (s: number): boolean => {
        const { x, z } = path.at(offset, s);
        if (grid.clearance(x, z) < KERB_WIDTH / 2 - 0.05) return false;
        return crossings.every((c) => Math.hypot(c.x - x, c.z - z) > half + 2.5 || Math.abs(alongTo(path, s, c)) > CROSSING_HALF);
      };
      let start = -1;
      for (let i = 0; i <= steps; i++) {
        const there = isThere(at(i));
        if (there && start < 0) start = i;
        const ends = !there || i === steps || at(i) - at(start) >= PIECE;
        if (start < 0 || !ends) continue;
        const end = there ? i : i - 1;
        if (at(end) - at(start) >= MIN_LENGTH) {
          const { x, z } = path.at(0, (at(start) + at(end)) / 2);
          addKerb(cells[cellOf(x, z)]!, path, side, half, at(start), at(end));
        }
        start = there && i < steps ? i : -1;
      }
    }
  }
  return cells.map((c) => c.finish());
}

/** Metres along the road from the point at `s` to another point. */
function alongTo(path: Path, s: number, to: { x: number; z: number }): number {
  const e = Math.min(0.5, path.total / 4), from = Math.min(Math.max(s, e), path.total - e);
  const a = path.at(0, from - e), b = path.at(0, from + e), here = path.at(0, s);
  const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return ((to.x - here.x) * (b.x - a.x) + (to.z - here.z) * (b.z - a.z)) / length;
}

function cellOf(x: number, z: number): number {
  const clamp = (v: number): number => Math.min(KERB_CELLS - 1, Math.max(0, Math.floor((v / BLOCK_SIZE) * KERB_CELLS)));
  return clamp(z) * KERB_CELLS + clamp(x);
}

/** Towards the road, on top and away from it. `d` is from the kerb line outwards. */
const FACES = [
  { from: [0, 0], to: [0.025, HEIGHT], out: -1, up: 0.15 },
  { from: [0.025, HEIGHT], to: [KERB_WIDTH - 0.01, HEIGHT], out: 0, up: 1 },
  { from: [KERB_WIDTH - 0.01, HEIGHT], to: [KERB_WIDTH, 0], out: 1, up: 0.1 },
] as const;

function addKerb(out: MeshWriter, path: Path, side: 1 | -1, half: number, from: number, to: number): void {
  const middle = path.slice(0, from, to);
  for (const face of FACES) {
    const [low, high] = [face.from, face.to].map(([d]) => path.slice(side * (half + d!), from, to)) as [[number, number, number][], [number, number, number][]];
    for (let i = 0; i + 1 < low.length; i++) {
      const [ax, az] = low[i]!, [bx, bz] = low[i + 1]!;
      const length = Math.hypot(bx - ax, bz - az);
      // Inside of a sharp bend an edge runs backwards.
      const isTurned = [low, high].some((line) => {
        const [mx, mz] = middle[i]!, [nx, nz] = middle[i + 1]!;
        return (line[i + 1]![0] - line[i]![0]) * (nx - mx) + (line[i + 1]![1] - line[i]![1]) * (nz - mz) <= 0;
      });
      if (length < 0.01 || isTurned) continue;
      // Away from the road.
      const ox = (-(bz - az) / length) * side, oz = ((bx - ax) / length) * side;
      const n = Math.hypot(face.out, face.up);
      const at = ([x, z, s]: readonly [number, number, number], [d, y]: readonly [number, number]): number =>
        out.vertex(x, y, z, (ox * face.out) / n, face.up / n, (oz * face.out) / n, STONE, [side * (half + d), s, half, Ground.Kerb]);
      const a = at(low[i]!, face.from), b = at(low[i + 1]!, face.from), c = at(high[i + 1]!, face.to), d = at(high[i]!, face.to);
      if (side > 0) out.quad(a, d, c, b);
      else out.quad(a, b, c, d);
    }
  }
}
