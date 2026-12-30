import { PropKind } from '../build/payload';

/** Models in web/public/plants/plants.glb, made by tools/blender. Each has a `_near` and a `_middle` version. */
export interface Species {
  readonly models: readonly string[];
  /** Linear colour of the bark, and how much of it peels off in light patches, as on a plane. */
  readonly bark: readonly [number, number, number];
  readonly peels: number;
  /** The map's scale of a tree goes from 0.58 to 1.2. For this species it becomes this range. */
  readonly grows?: readonly [number, number];
}

const planes = { models: ['plane0', 'plane1', 'plane2', 'plane3'], bark: [0.2, 0.18, 0.13], peels: 1, grows: [0.84, 1.08] } as const;
const elms = { models: ['elm0', 'elm1', 'elm2'], bark: [0.085, 0.066, 0.048], peels: 0 } as const;
const spruces = { models: ['spruce0', 'spruce1', 'spruce2'], bark: [0.1, 0.07, 0.05], peels: 0 } as const;
const poplars = { models: ['poplar0', 'poplar1', 'poplar2'], bark: [0.22, 0.21, 0.17], peels: 0.25 } as const;

/** What grows beside roads only on the Ultra level. */
export const FloraKind = { Bush: 100, Flowers: 101 } as const;
export type FloraKind = (typeof FloraKind)[keyof typeof FloraKind];

export const SPECIES: Readonly<Record<number, Species>> = {
  [PropKind.Tree]: elms, [PropKind.Plane]: planes, [PropKind.Spruce]: spruces, [PropKind.Poplar]: poplars,
  [FloraKind.Bush]: { models: ['bush0', 'bush1', 'bush2'], bark: [0.08, 0.06, 0.04], peels: 0 },
  [FloraKind.Flowers]: { models: ['flowers0', 'flowers1'], bark: [0.08, 0.06, 0.04], peels: 0 },
};

export function scaleOf({ grows }: Species, scale: number): number {
  return grows ? grows[0] + (grows[1] - grows[0]) * Math.min(1, Math.max(0, (scale - 0.58) / 0.62)) : scale;
}

/** Always the same one for the same place. */
export function modelAt(species: Species, x: number, z: number): string {
  const h = Math.sin(Math.round(x * 8) * 12.9898 + Math.round(z * 8) * 78.233) * 43758.5453;
  return species.models[Math.floor((h - Math.floor(h)) * species.models.length)]!;
}
