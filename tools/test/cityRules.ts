import type { BlockData } from '@game/web/contracts/block';
import { isDrivable, NO_NODE } from '@game/web/contracts/block';
import { signedArea } from '@game/web/contracts/geo';
import { BLOCK_SIZE } from '@game/web/contracts/units';
import type { Point, Polygon } from '../src/convert/geometry';
import { boxOf, contains, SpatialIndex, toUnits } from '../src/convert/geometry';

/** What docs/spec.md promises about decoded blocks. Returns the broken promises, empty when all hold. */
export function findProblems(blocks: readonly BlockData[]): string[] {
  const problems: string[] = [];
  const places = new Map<number, string>();
  const ends = new Set<string>();
  const inner = new Map<string, string>();

  for (const block of blocks) {
    const name = `${block.bx},${block.bz}`;
    const world = (x: number, z: number): string =>
      `${block.bx * BLOCK_SIZE + x},${block.bz * BLOCK_SIZE + z}`;
    block.roads.forEach((road, i) => {
      const p = road.points;
      for (const [node, at] of [
        [road.startNode, world(p[0]!, p[1]!)],
        [road.endNode, world(p.at(-2)!, p.at(-1)!)],
      ] as const) {
        if ((places.get(node) ?? at) !== at) problems.push(`node ${node} is in two places`);
        places.set(node, at);
        ends.add(`${node}`);
      }
      for (let k = 2; k < p.length; k += 2) {
        if (p[k] === p[k - 2] && p[k + 1] === p[k - 1]) problems.push(`${name} road ${i} repeats a point`);
        if (k < p.length - 2) inner.set(world(p[k]!, p[k + 1]!), `${name} road ${i}`);
      }
      if (p.some((v) => v < 0 || v > BLOCK_SIZE)) problems.push(`${name} road ${i} leaves its block`);
    });
    for (const [kind, items] of [
      ['building', block.buildings],
      ['area', block.areas],
    ] as const) {
      items.forEach((item, i) => {
        item.rings.forEach((ring, r) => {
          if (signedArea(ring) < 0 !== (r === 0))
            problems.push(`${name} ${kind} ${i} ring ${r} is turned the wrong way`);
          if (crossesItself(ring)) problems.push(`${name} ${kind} ${i} ring ${r} crosses itself`);
        });
      });
    }
    block.areas.forEach((area, i) => {
      if (area.rings.flat().some((v) => v < 0 || v > BLOCK_SIZE))
        problems.push(`${name} area ${i} leaves its block`);
    });
    block.points.forEach((point, i) => {
      if ([point.x, point.z].some((v) => v < 0 || v > BLOCK_SIZE))
        problems.push(`${name} point ${i} leaves its block`);
      if (
        point.node !== NO_NODE &&
        places.has(point.node) &&
        places.get(point.node) !== world(point.x, point.z)
      ) {
        problems.push(`${name} point ${i} is not at its node`);
      }
    });
  }
  return [...problems, ...findBlockedRoads(blocks)];
}

/** A road may end at a wall or a step behind it, as driveways do. Metres. */
const TOUCH = 1.5;

/** Middles of drivable roads that run into the wall of a building. */
function findBlockedRoads(blocks: readonly BlockData[]): string[] {
  const walls = new SpatialIndex<Polygon>();
  const toWorld = (block: BlockData, points: readonly number[]): Point[] => {
    const out: Point[] = [];
    for (let i = 0; i < points.length; i += 2) {
      out.push({
        x: toUnits(block.bx * BLOCK_SIZE + points[i]!),
        y: toUnits(block.bz * BLOCK_SIZE + points[i + 1]!),
      });
    }
    return out;
  };
  for (const block of blocks) {
    for (const b of block.buildings) {
      if (b.minHeight >= 3) continue;
      const polygon = b.rings.map((ring) => toWorld(block, ring));
      walls.add(boxOf(polygon), polygon);
    }
  }
  const problems: string[] = [];
  for (const block of blocks) {
    block.roads.forEach((road, i) => {
      if (!isDrivable(road.class) || road.tunnel) return;
      const line = toWorld(block, road.points);
      let inside = 0;
      for (let k = 1; k < line.length; k++) {
        const a = line[k - 1]!;
        const b = line[k]!;
        const length = Math.hypot(b.x - a.x, b.y - a.y) / toUnits(1);
        const steps = Math.ceil(length / 0.25);
        for (let s = 0; s < steps; s++) {
          const t = (s + 0.5) / steps;
          const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
          const box = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
          if (walls.query(box).some((w) => contains(w, p))) inside += length / steps;
        }
      }
      if (inside > TOUCH) {
        const where = `${block.bx},${block.bz} road ${i} (${road.name})`;
        problems.push(`${where} is inside a building for ${inside.toFixed(1)} m`);
      }
    });
  }
  return problems;
}

/** True when two sides that are not neighbours cross. Touching is allowed. */
export function crossesItself(ring: readonly number[]): boolean {
  const n = ring.length / 2;
  const at = (i: number): [number, number] => [ring[(i % n) * 2]!, ring[(i % n) * 2 + 1]!];
  const side = (a: [number, number], b: [number, number], c: [number, number]): number =>
    Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [a, b, c, d] = [at(i), at(i + 1), at(j), at(j + 1)];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  }
  return false;
}
