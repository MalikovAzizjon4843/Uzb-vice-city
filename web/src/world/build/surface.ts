import type { AreaKind, BlockData, Road } from '../../contracts/block';
import { AreaKind as Kind, RoadClass } from '../../contracts/block';
import type { FlatPoints } from '../../contracts/geo';
import { Surface } from '../../contracts/world';
import { areasInDrawOrder, roadsInDrawOrder } from './ground';
import { SURFACE_SIZE } from './payload';
import { distanceToSegment, rasterize } from './polygon';

const AREA_SURFACE: Readonly<Record<AreaKind, Surface>> = {
  [Kind.Park]: Surface.Grass,
  [Kind.Grass]: Surface.Grass,
  [Kind.Water]: Surface.Water,
  [Kind.Plaza]: Surface.Asphalt,
  [Kind.Parking]: Surface.Asphalt,
  [Kind.Sand]: Surface.Unpaved,
  [Kind.Forest]: Surface.Grass,
  [Kind.Sports]: Surface.Grass,
};

/** Paints the same shapes in the same order as the picture, one byte per square metre. */
export function buildSurface(block: BlockData): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(SURFACE_SIZE * SURFACE_SIZE).fill(Surface.Ground);
  for (const area of areasInDrawOrder(block.areas)) {
    const value = AREA_SURFACE[area.kind] ?? Surface.Ground;
    rasterize(area.rings, SURFACE_SIZE, (x, z) => void (out[z * SURFACE_SIZE + x] = value));
  }
  for (const road of roadsInDrawOrder(block.roads)) paintRoad(out, road);
  return out;
}

function paintRoad(out: Uint8Array, road: Road): void {
  const rough = road.unpaved || road.class === RoadClass.Track || road.class === RoadClass.Rail;
  const value = rough ? Surface.Unpaved : Surface.Asphalt;
  const half = road.width / 2;
  const p = road.points;
  const clamp = (v: number): number => Math.min(SURFACE_SIZE - 1, Math.max(0, Math.floor(v)));
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i]!, az = p[i + 1]!, bx = p[i + 2]!, bz = p[i + 3]!;
    const x1 = clamp(Math.max(ax, bx) + half), z1 = clamp(Math.max(az, bz) + half);
    for (let z = clamp(Math.min(az, bz) - half); z <= z1; z++) {
      for (let x = clamp(Math.min(ax, bx) - half); x <= x1; x++) {
        if (distanceToSegment(x + 0.5, z + 0.5, ax, az, bx, bz).distance <= half) out[z * SURFACE_SIZE + x] = value;
      }
    }
  }
}

/** 1 where a building stands, or something else that is as large as one. */
export function buildFootprints(block: BlockData, others: readonly FlatPoints[] = []): Uint8Array {
  const out = new Uint8Array(SURFACE_SIZE * SURFACE_SIZE);
  for (const b of block.buildings) rasterize(b.rings, SURFACE_SIZE, (x, z) => void (out[z * SURFACE_SIZE + x] = 1));
  for (const ring of others) rasterize([ring], SURFACE_SIZE, (x, z) => void (out[z * SURFACE_SIZE + x] = 1));
  return out;
}
