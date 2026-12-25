import type { Area, BlockData, Building, MapPoint, Road } from '@game/web/contracts/block';
import {
  AreaKind,
  BuildingKind,
  HeightSource,
  NO_NODE,
  PointKind,
  RoadClass,
  RoofShape,
} from '@game/web/contracts/block';
import type { CityConfig } from '@game/web/contracts/city';
import { listBlocks } from '@game/web/contracts/city';
import type { BlockIndex } from '@game/web/contracts/geo';
import { createProjection, orientRing } from '@game/web/contracts/geo';
import { BLOCK_SIZE } from '@game/web/contracts/units';
import type { CityOutput } from './writeCity';

/** Distance between streets. Streets sit half a step from the block border, so each one crosses it. */
const STEP = 128;
const STREET_WIDTH = 12;

/**
 * A made-up street grid that uses every record type, so the world, vehicle and minimap can be built
 * and tested without real map data. The result is the same on every run.
 */
export function buildSandbox(city: CityConfig): CityOutput {
  const { toWorld } = createProjection(city.center);
  return {
    cityId: city.id,
    sourceDate: '2026-01-01',
    attribution: [],
    blocks: listBlocks(city.bounds).map(buildBlock),
    spawns: city.spawns.map((s) => {
      const p = toWorld(s);
      return { id: s.id, name: s.name, x: nearestStreet(p.x), z: p.z, heading: 0 };
    }),
  };
}

function nearestStreet(v: number): number {
  return Math.floor(v / STEP) * STEP + STEP / 2;
}

function buildBlock({ bx, bz }: BlockIndex): BlockData {
  const buildings: Building[] = [];
  const roads: Road[] = [];
  const areas: Area[] = [];
  const points: MapPoint[] = [];
  const lots = BLOCK_SIZE / STEP;

  // Stops along each street: the west/north border, every junction, the east/south border.
  const stops = [0, ...Array.from({ length: lots }, (_, i) => i * STEP + STEP / 2), BLOCK_SIZE];
  for (let line = 0; line < lots; line++) {
    const c = line * STEP + STEP / 2;
    for (let i = 0; i + 1 < stops.length; i++) {
      const a = stops[i]!;
      const b = stops[i + 1]!;
      roads.push(street({ bx, bz }, [a, c, b, c], `${line + 1}-ko'cha`));
      roads.push(street({ bx, bz }, [c, a, c, b], `${line + 1}-shoh ko'cha`));
    }
  }

  // Lots between the streets. Those on the border are half size, so nothing overlaps a neighbour.
  const inset = STREET_WIDTH / 2 + 8;
  for (let i = 0; i + 1 < stops.length; i++) {
    for (let j = 0; j + 1 < stops.length; j++) {
      const x0 = stops[i]! + inset;
      const x1 = stops[i + 1]! - inset;
      const z0 = stops[j]! + inset;
      const z1 = stops[j + 1]! - inset;
      const seed = lotSeed(bx * lots + i, bz * lots + j);
      if (seed % 5 === 0) {
        areas.push({ kind: AreaKind.Park, name: "Bog'", rings: [rect(x0, z0, x1, z1)] });
        points.push(
          { kind: PointKind.Tree, x: (x0 + x1) / 2, z: (z0 + z1) / 2, heading: 0, node: NO_NODE },
          { kind: PointKind.Fountain, x: x0 + 5, z: z0 + 5, heading: 0, node: NO_NODE },
        );
        continue;
      }
      const levels = 1 + (seed % 12);
      const courtyard = seed % 7 === 1 && x1 - x0 > 60 && z1 - z0 > 60;
      buildings.push({
        seed,
        kind: levels > 4 ? BuildingKind.Apartments : BuildingKind.House,
        roof: levels > 4 ? RoofShape.Flat : RoofShape.Hipped,
        heightSource: HeightSource.Levels,
        height: Math.round(levels * 32) / 10,
        minHeight: 0,
        name: '',
        rings: courtyard
          ? [rect(x0, z0, x1, z1), orientRing(rect(x0 + 20, z0 + 20, x1 - 20, z1 - 20), 'hole')]
          : [rect(x0, z0, x1, z1)],
      });
    }
  }

  for (let i = 0; i < lots; i++) {
    const c = i * STEP + STEP / 2;
    points.push(
      { kind: PointKind.TrafficSignal, x: c, z: c, heading: 0, node: nodeId({ bx, bz }, c, c) },
      { kind: PointKind.StreetLamp, x: c + 8, z: c + 8, heading: Math.PI / 2, node: NO_NODE },
    );
  }
  return { bx, bz, buildings, roads, areas, points };
}

function street(block: BlockIndex, points: [number, number, number, number], name: string): Road {
  return {
    class: RoadClass.Secondary,
    oneway: false,
    bridge: false,
    tunnel: false,
    roundabout: false,
    unpaved: false,
    lanes: 4,
    layer: 0,
    width: STREET_WIDTH,
    speedLimit: 60,
    name,
    startNode: nodeId(block, points[0], points[1]),
    endNode: nodeId(block, points[2], points[3]),
    points,
  };
}

/** Depends only on the world position, so a border point gets the same id from both blocks. */
function nodeId({ bx, bz }: BlockIndex, x: number, z: number): number {
  const half = STEP / 2;
  const gx = (bx * BLOCK_SIZE + x) / half + 0x8000;
  const gz = (bz * BLOCK_SIZE + z) / half + 0x8000;
  return gx * 0x10000 + gz;
}

function rect(x0: number, z0: number, x1: number, z1: number): number[] {
  return orientRing([x0, z0, x1, z0, x1, z1, x0, z1], 'outer');
}

function lotSeed(i: number, j: number): number {
  return (Math.imul(i + 1000, 73856093) ^ Math.imul(j + 1000, 19349663)) >>> 0;
}
