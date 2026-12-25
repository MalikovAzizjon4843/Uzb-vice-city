import { AreaKind } from '@game/web/contracts/block';
import type { Tags } from '../osm/types';
import type { Polygon } from './geometry';
import { areaOf, boxOf, corridor, SpatialIndex, subtract } from './geometry';
import type { MapSource } from './source';
import { isYes, nameOf, parseMeters } from './tags';

export interface GroundArea {
  readonly kind: AreaKind;
  readonly name: string;
  readonly polygon: Polygon;
}

/** Drawing order inside a block: a later kind lies on top of an earlier one. */
const ORDER: readonly AreaKind[] = [
  AreaKind.Forest,
  AreaKind.Park,
  AreaKind.Grass,
  AreaKind.Sand,
  AreaKind.Plaza,
  AreaKind.Parking,
  AreaKind.Sports,
  AreaKind.Water,
];
const MIN_AREA = 4;

/** Widths in metres of waterways drawn only as a line. Ditches are too narrow to show. */
const WATERWAY_WIDTH: Readonly<Record<string, number>> = { river: 15, canal: 8, stream: 3 };

export function classifyArea(tags: Tags): AreaKind | undefined {
  const { natural, landuse, leisure, amenity, highway, place, water, waterway } = tags;
  if (tags['building'] || isUnderground(tags)) return undefined;
  if (
    natural === 'water' ||
    water ||
    waterway === 'riverbank' ||
    landuse === 'reservoir' ||
    landuse === 'basin'
  ) {
    return AreaKind.Water;
  }
  if (leisure === 'swimming_pool' || amenity === 'fountain') return AreaKind.Water;
  if (leisure === 'pitch' || leisure === 'track' || leisure === 'playground') return AreaKind.Sports;
  if (amenity === 'parking') return AreaKind.Parking;
  if (place === 'square' || ((highway === 'pedestrian' || highway === 'footway') && isYes(tags['area']))) {
    return AreaKind.Plaza;
  }
  if (natural === 'sand' || natural === 'beach') return AreaKind.Sand;
  if (natural === 'wood' || landuse === 'forest') return AreaKind.Forest;
  if (leisure === 'park' || leisure === 'garden') return AreaKind.Park;
  if (
    landuse &&
    ['grass', 'meadow', 'village_green', 'flowerbed', 'recreation_ground', 'orchard'].includes(landuse)
  ) {
    return AreaKind.Grass;
  }
  if (natural === 'grassland' || natural === 'scrub' || natural === 'shrubbery') return AreaKind.Grass;
  return undefined;
}

export function isUnderground(tags: Tags): boolean {
  return (
    tags['location'] === 'underground' ||
    tags['parking'] === 'underground' ||
    tags['parking'] === 'multi-storey' ||
    isYes(tags['tunnel']) ||
    Number(tags['layer']) < 0
  );
}

export function buildAreas(source: MapSource): GroundArea[] {
  const out: GroundArea[] = [];
  const water = new SpatialIndex<Polygon>();
  for (const area of source.areas) {
    const kind = classifyArea(area.tags);
    if (kind === undefined) continue;
    for (const polygon of area.polygons) {
      if (areaOf(polygon) < MIN_AREA) continue;
      out.push({ kind, name: nameOf(area.tags), polygon });
      if (kind === AreaKind.Water) water.add(boxOf(polygon), polygon);
    }
  }

  for (const way of source.ways) {
    const width = parseMeters(way.tags['width']) ?? WATERWAY_WIDTH[way.tags['waterway'] ?? ''];
    if (!way.tags['waterway'] || WATERWAY_WIDTH[way.tags['waterway']] === undefined || !width) continue;
    if (isUnderground(way.tags)) continue;
    const line = source.line(way.refs);
    if (!line) continue;
    // Where the banks are mapped too, the line only repeats them.
    const strip = corridor(line, width, 'round');
    for (const polygon of subtract(strip, water.query(boxOf(strip.flat())))) {
      if (areaOf(polygon) >= MIN_AREA) out.push({ kind: AreaKind.Water, name: nameOf(way.tags), polygon });
    }
  }
  // Within a kind the largest goes first, so a small one inside it stays visible.
  return out
    .map((area) => ({ area, size: areaOf(area.polygon) }))
    .sort((a, b) => ORDER.indexOf(a.area.kind) - ORDER.indexOf(b.area.kind) || b.size - a.size)
    .map(({ area }) => area);
}
