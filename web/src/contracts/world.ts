import type { Material, Texture, Vector2 } from 'three';
import type { BlockIndex, PlanePoint } from './geo';
import type { LandmarkIcon } from './landmark';
import type { MapPoint, Road } from './block';
import type { GameContext, GameSystem } from './game';
import type { SpawnPoint } from './manifest';

/** Owned by web/src/world. Everything here is in world metres. */
export interface WorldApi extends GameSystem {
  /** From the city manifest. Never empty. */
  readonly spawns: readonly SpawnPoint[];

  /** Resolves when the blocks around the point are visible and have colliders. */
  loadAround(x: number, z: number): Promise<void>;

  /** Call it every frame with the player's position. Loads blocks ahead and frees those far behind. */
  setFocus(x: number, z: number): void;

  /** Surface under a point. Unloaded places count as Ground. */
  surfaceAt(x: number, z: number): Surface;

  /** Closest drivable road among loaded blocks, or null when none is within `maxDistance`. */
  nearestRoad(x: number, z: number, maxDistance: number): RoadHit | null;

  /** Loaded blocks with their roads and points in block-local metres, for the minimap and traffic. */
  readonly loadedBlocks: ReadonlyMap<string, LoadedBlock>;

  /** Famous places of the city, for maps. The same for the whole game, loaded or not. */
  readonly landmarks: readonly Landmark[];

  /** Called after a block appears in or leaves `loadedBlocks`. Returns the unsubscribe function. */
  onBlocksChanged(listener: () => void): () => void;

  /** Hours in [0, 24). Other modules read it for headlights and street lamps. */
  readonly timeOfDay: number;
  setTimeOfDay(hours: number): void;
  /** 0 in full daylight, 1 at night. */
  readonly darkness: number;
  /** A small picture of sky and street all around, for shiny things. The same object for the whole game. */
  readonly reflections: Texture;
  /** The haze that web/src/picture lays over the finished scene on the Ultra level. Null on the others, where three.js does it. */
  readonly air: Air | null;
  /** On the Ultra level: the ground takes a picture of what it mirrors while it is wet. Null on the others. */
  readonly wetGround: WetGround | null;
  /**
   * Worn white paint for instanced squares of 1 m on the road, on the Ultra level. Their geometry needs `detail` and `color`,
   * see PAINT_CODE. Null on the others.
   */
  readonly roadPaint: Material | null;
}

/** The fourth number of `detail` for `WorldApi.roadPaint`. The first is the place across the square, the other two are 0. */
export const PAINT_CODE = 7 * 16;

export interface WetGround {
  /** Water on it, 0..1. */
  readonly wetness: number;
  /** 0 in full daylight, 1 at night. */
  readonly darkness: number;
  /** Runs `draw`, which draws the scene as seen from below the ground, with simpler plants. */
  whileMirrored(draw: () => void): void;
  /** The picture, with left and right changed, for a screen of this many pixels. `share` fades it in. Null for none. */
  mirror(picture: Texture | null, screen: Vector2, share: number): void;
}

export interface Air {
  /** Haze begins and hides everything at these distances, metres. */
  readonly near: number;
  readonly far: number;
  /** A little haze everywhere, per metre. */
  readonly thin: number;
  /** Its light all around, one row. It begins at +X and turns towards +Z. */
  readonly ring: Texture;
}

export interface Landmark extends PlanePoint {
  readonly id: string;
  readonly name: string;
  readonly icon: LandmarkIcon;
}

export type CreateWorld = (ctx: GameContext) => Promise<WorldApi>;

export interface LoadedBlock extends BlockIndex {
  readonly roads: readonly Road[];
  /** Signals, crossings and street objects, block-local like the roads. */
  readonly points: readonly MapPoint[];
}

export function blockKey({ bx, bz }: BlockIndex): string {
  return `${bx}_${bz}`;
}

export const Surface = { Ground: 0, Asphalt: 1, Unpaved: 2, Grass: 3, Water: 4 } as const;
export type Surface = (typeof Surface)[keyof typeof Surface];

export interface RoadHit {
  readonly road: Road;
  readonly block: BlockIndex;
  /** Closest point on the centre line. */
  readonly x: number;
  readonly z: number;
  /** Direction of the road at that point, from its first point to its last. */
  readonly heading: number;
  readonly distance: number;
}
