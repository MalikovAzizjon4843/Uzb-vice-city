import type { BlockIndex, FlatPoints } from './geo';

/**
 * Decoded contents of one 512 m block. The byte layout is in blockCodec.ts and docs/spec.md.
 * Every coordinate is in metres, relative to the block's minimum corner.
 * Rings are open (the first point is not repeated), outer rings counter-clockwise seen from above,
 * holes clockwise.
 */

/** Raise it when old files can no longer be read correctly. Adding a new section does not need it. */
export const BLOCK_FORMAT_VERSION = 1;

/** Marks an absent graph node or name. */
export const NO_NODE = 0xffffffff;

export interface BlockData extends BlockIndex {
  readonly buildings: readonly Building[];
  readonly roads: readonly Road[];
  readonly areas: readonly Area[];
  readonly points: readonly MapPoint[];
}

// The numbers below are stored in files: append new ones, never renumber.

export const BuildingKind = {
  Other: 0,
  House: 1,
  Apartments: 2,
  Office: 3,
  Retail: 4,
  Industrial: 5,
  School: 6,
  Hospital: 7,
  Hotel: 8,
  Mosque: 9,
  Civic: 10,
  Garage: 11,
} as const;
export type BuildingKind = (typeof BuildingKind)[keyof typeof BuildingKind];

export const RoofShape = { Flat: 0, Gabled: 1, Hipped: 2, Dome: 3 } as const;
export type RoofShape = (typeof RoofShape)[keyof typeof RoofShape];

/** Where the height came from: the `height` tag, `building:levels`, or a guess from the kind. */
export const HeightSource = { Tag: 0, Levels: 1, Estimate: 2 } as const;
export type HeightSource = (typeof HeightSource)[keyof typeof HeightSource];

export interface Building {
  /** Stable random number derived from the source id, for picking colours and facades. */
  readonly seed: number;
  readonly kind: BuildingKind;
  readonly roof: RoofShape;
  readonly heightSource: HeightSource;
  /** Top above the ground. Stored with 0.1 m precision. */
  readonly height: number;
  /** Bottom above the ground, more than 0 for parts that overhang. */
  readonly minHeight: number;
  /** Empty when unknown. */
  readonly name: string;
  /** rings[0] is the outline, the rest are holes. A building is never cut at a block border. */
  readonly rings: readonly FlatPoints[];
}

export const RoadClass = {
  Motorway: 0,
  Trunk: 1,
  Primary: 2,
  Secondary: 3,
  Tertiary: 4,
  Residential: 5,
  Service: 6,
  Living: 7,
  Pedestrian: 8,
  Footway: 9,
  Track: 10,
  Rail: 11,
  Tram: 12,
} as const;
export type RoadClass = (typeof RoadClass)[keyof typeof RoadClass];

/** Classes that cars, traffic, routes and spawns may use. */
export function isDrivable(roadClass: RoadClass): boolean {
  return roadClass <= RoadClass.Living || roadClass === RoadClass.Track;
}

/**
 * A piece of road between two graph nodes. The converter splits roads at every junction and at every
 * block border, so inner points are never shared with another road.
 */
export interface Road {
  readonly class: RoadClass;
  /** Traffic goes only from the first point to the last. */
  readonly oneway: boolean;
  readonly bridge: boolean;
  readonly tunnel: boolean;
  readonly roundabout: boolean;
  readonly unpaved: boolean;
  /** Total for both directions. */
  readonly lanes: number;
  /** OSM layer, for draw order only: format 1 keeps every road at ground level. */
  readonly layer: number;
  /** Carriageway width in metres, stored with 1 cm precision. */
  readonly width: number;
  /** km/h, 0 when unknown. */
  readonly speedLimit: number;
  readonly name: string;
  /** Node ids are unique in the city. A border cut has the same id in both blocks. */
  readonly startNode: number;
  readonly endNode: number;
  readonly points: FlatPoints;
}

export const AreaKind = {
  Park: 0,
  Grass: 1,
  Water: 2,
  Plaza: 3,
  Parking: 4,
  Sand: 5,
  Forest: 6,
  Sports: 7,
} as const;
export type AreaKind = (typeof AreaKind)[keyof typeof AreaKind];

/** Ground cover, cut at the block border. Anything not covered is plain ground. */
export interface Area {
  readonly kind: AreaKind;
  readonly name: string;
  readonly rings: readonly FlatPoints[];
}

export const PointKind = {
  Tree: 0,
  StreetLamp: 1,
  TrafficSignal: 2,
  Crossing: 3,
  BusStop: 4,
  Fountain: 5,
  Fuel: 6,
} as const;
export type PointKind = (typeof PointKind)[keyof typeof PointKind];

export interface MapPoint {
  readonly kind: PointKind;
  readonly x: number;
  readonly z: number;
  /** Compass heading in radians, stored in 256 steps. */
  readonly heading: number;
  /** Graph node this point sits on (signals, crossings), or NO_NODE. */
  readonly node: number;
}
