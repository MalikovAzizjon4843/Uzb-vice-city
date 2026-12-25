import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeBlock } from '@game/web/contracts/blockCodec';
import { blockOrigin } from '@game/web/contracts/geo';
import { assertManifest, blockFileName } from '@game/web/contracts/manifest';
import type { CityRoutes, RaceRoute } from '../src/routes/buildRoutes';
import { buildRoutes } from '../src/routes/buildRoutes';
import { cityOutputDir, readCity, repoRoot, routesFile } from '../src/paths';

/** Metres behind the start line that the grid of ten cars needs. */
const GRID = 50;

const cities = (await Promise.all(
  (await readdir(join(repoRoot, 'cities')))
    .filter((f) => f.endsWith('.json'))
    .map((f) => readCity(basename(f, '.json'))),
)).filter((c) => c.races.length > 0 && existsSync(join(cityOutputDir(c.id), 'manifest.json')));

describe.each(cities.map((c) => ({ id: c.id, city: c })))('race routes of $id', async ({ city }) => {
  const dir = cityOutputDir(city.id);
  const manifest = assertManifest(JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')), city.id);
  const blocks = await Promise.all(
    manifest.blocks.map(async (b) => decodeBlock(new Uint8Array(await readFile(join(dir, 'blocks', blockFileName(b)))))),
  );
  const routes = JSON.parse(await readFile(routesFile(city.id), 'utf8')) as CityRoutes;

  it('match the city file and the blocks (npm run routes -- {cityId})', () => {
    expect(routes).toEqual(buildRoutes(city, blocks));
  });

  it('keep clear of buildings', () => {
    const rings = blocks.flatMap((b) => {
      const o = blockOrigin(b);
      return b.buildings.filter((x) => x.minHeight < 3).map((x) => x.rings[0]!.map((v, i) => v + (i % 2 === 0 ? o.x : o.z)));
    });
    const hits = routes.races.flatMap((r) => points(r).filter((p) => rings.some((ring) => isInside(p, ring))));
    expect(hits).toEqual([]);
  });

  it.each(routes.races.map((r) => ({ id: r.id, route: r })))('$id can be raced', ({ route }) => {
    const line = points(route);
    const step = route.length / line.length;
    expect(step).toBeGreaterThan(3);
    line.forEach((p, i) => {
      const next = line[(i + 1) % line.length]!;
      expect(Math.hypot(next.x - p.x, next.z - p.z)).toBeLessThan(5);
      expect(p.halfWidth).toBeGreaterThanOrEqual(1.5);
    });
    // Gates in order, none too far from the last one, and the first one is the start.
    expect(route.gates.length).toBeGreaterThan(1);
    expect(route.gates[0]!.s).toBe(0);
    route.gates.forEach((g, i) => {
      const gap = (route.gates[i + 1]?.s ?? route.length) - g.s;
      expect(gap).toBeGreaterThan(20);
      expect(gap).toBeLessThan(450);
    });
    // The grid is on a straight that is wide enough for two cars.
    const { heading } = route.gates[0]!;
    for (let i = 1; i * step < GRID; i++) {
      const a = line.at(-i - 1)!, b = line.at(-i)!;
      expect(Math.cos(Math.atan2(b.x - a.x, a.z - b.z) - heading)).toBeGreaterThan(0.97);
      expect(b.halfWidth).toBeGreaterThan(2.8);
    }
  });
});

function points({ line }: RaceRoute): { x: number; z: number; halfWidth: number }[] {
  return Array.from({ length: line.length / 3 }, (_, i) => ({ x: line[i * 3]!, z: line[i * 3 + 1]!, halfWidth: line[i * 3 + 2]! }));
}

function isInside({ x, z }: { x: number; z: number }, ring: readonly number[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const zi = ring[i + 1]!, zj = ring[j + 1]!;
    if (zi > z !== zj > z && x < ((ring[j]! - ring[i]!) * (z - zi)) / (zj - zi) + ring[i]!) inside = !inside;
  }
  return inside;
}
