import type { HeightSource as HeightSourceType } from '@game/web/contracts/block';
import { BuildingKind, HeightSource, isDrivable, RoofShape } from '@game/web/contracts/block';
import { LEVEL_HEIGHT } from '@game/web/contracts/units';
import type { Tags } from '../osm/types';
import type { Polygon } from './geometry';
import {
  areaOf,
  boxOf,
  centroid,
  contains,
  corridor,
  fromRings,
  intersect,
  SpatialIndex,
  subtract,
  toUnits,
} from './geometry';
import type { RoadPiece } from './roads';
import type { MapSource } from './source';
import { hash, nameOf, parseLevels, parseMeters } from './tags';

export interface Structure {
  readonly source: 'osm' | 'footprint';
  readonly seed: number;
  readonly kind: BuildingKind;
  readonly roof: RoofShape;
  readonly heightSource: HeightSourceType;
  readonly height: number;
  readonly minHeight: number;
  readonly name: string;
  readonly polygon: Polygon;
}

/** Smaller things are kiosks, chimneys and drawing mistakes. */
const MIN_AREA = 6;
/** Cars pass below anything at least this high. */
export const CLEARANCE = 4.5;
const ROOF_THICKNESS = 0.6;
/** Tags reach this high for a mast. Buildings above it are typing mistakes. */
const MAX_HEIGHT = 500;

const KINDS: Readonly<Record<string, BuildingKind>> = {
  house: BuildingKind.House,
  detached: BuildingKind.House,
  semidetached_house: BuildingKind.House,
  terrace: BuildingKind.House,
  bungalow: BuildingKind.House,
  cabin: BuildingKind.House,
  farm: BuildingKind.House,
  apartments: BuildingKind.Apartments,
  residential: BuildingKind.Apartments,
  dormitory: BuildingKind.Apartments,
  office: BuildingKind.Office,
  commercial: BuildingKind.Office,
  retail: BuildingKind.Retail,
  supermarket: BuildingKind.Retail,
  kiosk: BuildingKind.Retail,
  shop: BuildingKind.Retail,
  mall: BuildingKind.Retail,
  industrial: BuildingKind.Industrial,
  warehouse: BuildingKind.Industrial,
  manufacture: BuildingKind.Industrial,
  factory: BuildingKind.Industrial,
  service: BuildingKind.Industrial,
  transformer_tower: BuildingKind.Industrial,
  school: BuildingKind.School,
  kindergarten: BuildingKind.School,
  university: BuildingKind.School,
  college: BuildingKind.School,
  hospital: BuildingKind.Hospital,
  clinic: BuildingKind.Hospital,
  hotel: BuildingKind.Hotel,
  mosque: BuildingKind.Mosque,
  civic: BuildingKind.Civic,
  public: BuildingKind.Civic,
  government: BuildingKind.Civic,
  theatre: BuildingKind.Civic,
  museum: BuildingKind.Civic,
  library: BuildingKind.Civic,
  train_station: BuildingKind.Civic,
  stadium: BuildingKind.Civic,
  sports_hall: BuildingKind.Civic,
  sports_centre: BuildingKind.Civic,
  cathedral: BuildingKind.Civic,
  church: BuildingKind.Civic,
  synagogue: BuildingKind.Civic,
  garage: BuildingKind.Garage,
  garages: BuildingKind.Garage,
  carport: BuildingKind.Garage,
  shed: BuildingKind.Garage,
};

const USES: Readonly<Record<string, BuildingKind>> = {
  school: BuildingKind.School,
  kindergarten: BuildingKind.School,
  university: BuildingKind.School,
  college: BuildingKind.School,
  hospital: BuildingKind.Hospital,
  clinic: BuildingKind.Hospital,
  theatre: BuildingKind.Civic,
  cinema: BuildingKind.Civic,
  arts_centre: BuildingKind.Civic,
  library: BuildingKind.Civic,
  courthouse: BuildingKind.Civic,
  townhall: BuildingKind.Civic,
  police: BuildingKind.Civic,
  fire_station: BuildingKind.Civic,
  embassy: BuildingKind.Civic,
  bank: BuildingKind.Office,
  marketplace: BuildingKind.Retail,
  restaurant: BuildingKind.Retail,
  cafe: BuildingKind.Retail,
  fast_food: BuildingKind.Retail,
  pharmacy: BuildingKind.Retail,
  fuel: BuildingKind.Retail,
};

const LANDUSE: Readonly<Record<string, BuildingKind>> = {
  industrial: BuildingKind.Industrial,
  railway: BuildingKind.Industrial,
  garages: BuildingKind.Garage,
  retail: BuildingKind.Retail,
  commercial: BuildingKind.Office,
};

const ROOFS: Readonly<Record<string, RoofShape>> = {
  flat: RoofShape.Flat,
  gabled: RoofShape.Gabled,
  'half-hipped': RoofShape.Gabled,
  gambrel: RoofShape.Gabled,
  saltbox: RoofShape.Gabled,
  hipped: RoofShape.Hipped,
  pyramidal: RoofShape.Hipped,
  mansard: RoofShape.Hipped,
  dome: RoofShape.Dome,
  onion: RoofShape.Dome,
};

function kindFromTags(tags: Tags): BuildingKind | undefined {
  if (tags['religion'] === 'muslim') return BuildingKind.Mosque;
  const own = KINDS[tags['building'] ?? ''] ?? KINDS[tags['building:part'] ?? ''];
  if (own !== undefined) return own;
  if (tags['tourism'] === 'hotel' || tags['tourism'] === 'hostel') return BuildingKind.Hotel;
  if (tags['tourism'] === 'museum' || tags['tourism'] === 'gallery') return BuildingKind.Civic;
  if (tags['shop']) return BuildingKind.Retail;
  if (tags['office'] === 'government' || tags['office'] === 'diplomatic') return BuildingKind.Civic;
  if (tags['office']) return BuildingKind.Office;
  return USES[tags['amenity'] ?? ''];
}

/** Metres above the ground for a building with no tags about its height. Deliberately simple. */
export function estimateHeight(kind: BuildingKind, area: number): number {
  const floors = (n: number): number => Math.round(n * LEVEL_HEIGHT * 10) / 10;
  switch (kind) {
    case BuildingKind.House:
      return area > 220 ? floors(2) : 4;
    case BuildingKind.Apartments:
      return area < 250 ? floors(2) : floors(4);
    case BuildingKind.Office:
      return area < 200 ? floors(2) : floors(4);
    case BuildingKind.Retail:
      return area < 60 ? 3 : area < 400 ? 4.5 : 8;
    case BuildingKind.Industrial:
      return area < 60 ? 3 : 8;
    case BuildingKind.School:
      return area < 200 ? 4 : floors(3);
    case BuildingKind.Hospital:
      return area < 200 ? 4 : floors(3);
    case BuildingKind.Hotel:
      return area < 400 ? floors(3) : floors(7);
    case BuildingKind.Mosque:
      return area < 150 ? 5 : 10;
    case BuildingKind.Civic:
      return area < 200 ? 4 : 12;
    case BuildingKind.Garage:
      return 3;
    case BuildingKind.Other:
      return area < 60 ? 3 : area < 250 ? 4 : area < 1000 ? floors(2) : floors(3);
  }
}

function heightOf(
  tags: Tags,
  kind: BuildingKind,
  area: number,
): Pick<Structure, 'height' | 'minHeight' | 'heightSource'> {
  const minHeight = parseMeters(tags['min_height']) ?? parseLevels(tags['building:min_level']) ?? 0;
  const tagged = parseMeters(tags['height'] ?? tags['building:height']);
  const levels = parseLevels(tags['building:levels']);
  const usable = (h: number | undefined): h is number => h !== undefined && h >= 1 && h <= MAX_HEIGHT;
  let height: number;
  let heightSource: HeightSourceType;
  if (usable(tagged)) [height, heightSource] = [tagged, HeightSource.Tag];
  else if (usable(levels)) [height, heightSource] = [levels, HeightSource.Levels];
  else [height, heightSource] = [estimateHeight(kind, area), HeightSource.Estimate];

  // A canopy: only the roof is solid, cars and people go below it.
  const isCanopy =
    tags['building'] === 'roof' || tags['building'] === 'carport' || tags['building:part'] === 'roof';
  if (isCanopy && minHeight === 0) {
    if (heightSource === HeightSource.Estimate) height = CLEARANCE + ROOF_THICKNESS;
    return { height, heightSource, minHeight: Math.max(0, height - ROOF_THICKNESS) };
  }
  // An impossible pair is a mistake in one of the two. Standing on the ground is the safer reading.
  return { height, heightSource, minHeight: minHeight < height - 0.1 ? minHeight : 0 };
}

/** Tells what an untagged building probably is from the zone around it. */
class Zones {
  readonly #index = new SpatialIndex<{ polygon: Polygon; kind: BuildingKind | 'residential' }>();

  constructor(source: MapSource) {
    for (const { tags, polygons } of source.areas) {
      if (tags['building']) continue;
      const landuse = tags['landuse'] ?? '';
      const kind =
        landuse === 'residential'
          ? 'residential'
          : (LANDUSE[landuse] ?? (tags['amenity'] === 'parking' ? undefined : USES[tags['amenity'] ?? '']));
      if (kind === undefined) continue;
      for (const polygon of polygons) this.#index.add(boxOf(polygon), { polygon, kind });
    }
  }

  kindOf(polygon: Polygon, area: number): BuildingKind {
    const p = centroid(polygon);
    const zones = this.#index
      .query({ x0: p.x, y0: p.y, x1: p.x, y1: p.y })
      .filter((z) => contains(z.polygon, p))
      .sort((a, b) => areaOf(a.polygon) - areaOf(b.polygon));
    // The smallest zone knows best: a school stands inside a residential area, not the other way round.
    const kind = zones[0]?.kind;
    if (kind === undefined) return BuildingKind.Other;
    if (kind !== 'residential') return kind;
    return area < 350 ? BuildingKind.House : BuildingKind.Apartments;
  }
}

function isBuilding(tags: Tags, key: 'building' | 'building:part'): boolean {
  const value = tags[key];
  return (
    !!value &&
    value !== 'no' &&
    value !== 'ruins' &&
    tags['location'] !== 'underground' &&
    !(Number(tags['layer']) < 0)
  );
}

export function buildOsmStructures(source: MapSource): Structure[] {
  const zones = new Zones(source);
  const parts = new SpatialIndex<{ key: string; tags: Tags; polygon: Polygon; area: number }>();
  const allParts: { key: string; tags: Tags; polygon: Polygon; area: number }[] = [];
  for (const { key, tags, polygons } of source.areas) {
    if (!isBuilding(tags, 'building:part') || isBuilding(tags, 'building')) continue;
    for (const polygon of polygons) {
      const part = { key, tags, polygon, area: areaOf(polygon) };
      if (part.area < 1) continue;
      parts.add(boxOf(polygon), part);
      allParts.push(part);
    }
  }

  const out: Structure[] = [];
  const parentOf = new Map<object, { tags: Tags; kind: BuildingKind }>();
  for (const { key, tags, polygons } of source.areas) {
    if (!isBuilding(tags, 'building')) continue;
    polygons.forEach((polygon, i) => {
      const area = areaOf(polygon);
      if (area < MIN_AREA) return;
      const kind = kindFromTags(tags) ?? zones.kindOf(polygon, area);
      const own = parts.query(boxOf(polygon)).filter((p) => {
        return sum(intersect([p.polygon], [polygon]).map(areaOf)) > p.area / 2;
      });
      for (const part of own) if (!parentOf.has(part)) parentOf.set(part, { tags, kind });
      const covered = sum(
        intersect(
          own.map((p) => p.polygon),
          [polygon],
        ).map(areaOf),
      );
      // Parts describe the building better than its outline, but only when they describe all of it.
      if (covered > area * 0.7) return;
      out.push(structure(`${key}.${i}`, tags, kind, polygon, area));
    });
  }
  for (const part of allParts) {
    const parent = parentOf.get(part);
    const kind = kindFromTags(part.tags) ?? parent?.kind ?? zones.kindOf(part.polygon, part.area);
    // A part without its own height is as high as the whole building.
    const heights = parent && !part.tags['height'] && !part.tags['building:levels'] ? parent.tags : {};
    out.push(
      structure(
        part.key,
        { ...pick(heights, ['height', 'building:levels']), ...part.tags },
        kind,
        part.polygon,
        part.area,
      ),
    );
  }
  return out;
}

function structure(key: string, tags: Tags, kind: BuildingKind, polygon: Polygon, area: number): Structure {
  return {
    source: 'osm',
    seed: hash(key),
    kind,
    roof: ROOFS[tags['roof:shape'] ?? ''] ?? defaultRoof(kind, polygon, area),
    ...heightOf(tags, kind, area),
    name: nameOf(tags),
    polygon,
  };
}

function defaultRoof(kind: BuildingKind, polygon: Polygon, area: number): RoofShape {
  // Pitched roofs look right only on simple outlines.
  const isSimple = polygon.length === 1 && polygon[0]!.length <= 6 && area < 400;
  return kind === BuildingKind.House && isSimple ? RoofShape.Hipped : RoofShape.Flat;
}

/** Adds outlines found on satellite images where OSM has no building. */
export function addFootprints(
  osm: readonly Structure[],
  footprints: readonly Polygon[],
  source: MapSource,
): Structure[] {
  const zones = new Zones(source);
  const taken = new SpatialIndex<Polygon>();
  for (const s of osm) taken.add(boxOf(s.polygon), s.polygon);
  const water = new SpatialIndex<Polygon>();
  for (const { tags, polygons } of source.areas) {
    if (tags['natural'] === 'water') for (const p of polygons) water.add(boxOf(p), p);
  }

  const out: Structure[] = [];
  for (const raw of footprints) {
    const polygon = fromRings(raw)[0];
    if (!polygon) continue;
    const area = areaOf(polygon);
    if (area < 20) continue;
    const box = boxOf(polygon);
    const overlap = (index: SpatialIndex<Polygon>): number =>
      sum(intersect([polygon], index.query(box)).map(areaOf));
    // The same building drawn from another image is shifted by a few metres, so any real overlap counts.
    if (overlap(taken) > area * 0.1 || overlap(water) > area * 0.5) continue;
    const kind = zones.kindOf(polygon, area);
    const first = polygon[0]![0]!;
    out.push({
      source: 'footprint',
      seed: hash(`f${first.x},${first.y}`),
      kind,
      roof: defaultRoof(kind, polygon, area),
      ...heightOf({}, kind, area),
      name: '',
      polygon,
    });
    taken.add(box, polygon);
  }
  return out;
}

export interface ClearResult {
  readonly structures: readonly Structure[];
  readonly passages: number;
  readonly trimmed: number;
  readonly dropped: number;
}

/**
 * Buildings are solid in the game and roads are not, so a building on a road would be an invisible trap.
 * A road through an OSM building becomes a passage under it. A footprint gives way to the road, and one that
 * a footpath crosses is most likely a paved square or a shadow, not a building.
 */
export function clearRoads(structures: readonly Structure[], pieces: readonly RoadPiece[]): ClearResult {
  const roads = new SpatialIndex<RoadPiece>();
  const paths = new SpatialIndex<RoadPiece>();
  for (const p of pieces) {
    if (p.tunnel) continue;
    if (isDrivable(p.class)) roads.add(boxOf([p.line], toUnits(p.width / 2)), p);
    else if (!p.passage) paths.add(boxOf([p.line]), p);
  }
  const lengthInside = (lines: readonly RoadPiece[], polygon: Polygon): number =>
    sum(lines.flatMap((r) => intersect(corridor(r.line, 1, 'flat'), [polygon])).map(areaOf));

  const out: Structure[] = [];
  let passages = 0;
  let trimmed = 0;
  let dropped = 0;
  for (const s of structures) {
    if (s.source === 'footprint' && lengthInside(paths.query(boxOf(s.polygon)), s.polygon) > 2) {
      dropped++;
      continue;
    }
    const near = s.minHeight >= CLEARANCE ? [] : roads.query(boxOf(s.polygon));
    if (near.length === 0) {
      out.push(s);
      continue;
    }
    const area = areaOf(s.polygon);
    if (s.source === 'footprint') {
      const rest = subtract(
        [s.polygon],
        near.flatMap((r) => corridor(r.line, r.width, 'round')),
      );
      const largest = rest.sort((a, b) => areaOf(b) - areaOf(a))[0];
      const left = largest ? areaOf(largest) : 0;
      if (left > area * 0.99) out.push(s);
      else if (largest && left > area * 0.6) {
        out.push({ ...s, polygon: largest });
        trimmed++;
      } else dropped++;
      continue;
    }
    // Widths are often guesses, so only a road whose middle goes through the building opens it.
    const through = near.filter((r) => lengthInside([r], s.polygon) > 1);
    if (through.length === 0) {
      out.push(s);
      continue;
    }
    const opening = through.flatMap((r) => corridor(r.line, r.width, 'round'));
    for (const polygon of subtract([s.polygon], opening)) {
      if (areaOf(polygon) >= MIN_AREA) out.push({ ...s, polygon });
    }
    if (s.height > CLEARANCE + ROOF_THICKNESS) {
      for (const polygon of intersect([s.polygon], opening)) {
        if (areaOf(polygon) >= 1) out.push({ ...s, polygon, minHeight: CLEARANCE });
      }
    }
    passages++;
  }
  return { structures: out, passages, trimmed, dropped };
}

function pick(tags: Tags, keys: readonly string[]): Tags {
  return Object.fromEntries(keys.flatMap((k) => (tags[k] === undefined ? [] : [[k, tags[k]]])));
}

function sum(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0);
}
