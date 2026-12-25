/** Body styles of other cars. All are made up. Sizes in metres, mass in kilograms. */
export interface CarType {
  readonly halfLength: number;
  readonly halfWidth: number;
  readonly height: number;
  readonly mass: number;
  /** How common it is. */
  readonly share: number;
}

export const CAR_TYPES: readonly CarType[] = [
  { halfLength: 2.2, halfWidth: 0.88, height: 1.45, mass: 1250, share: 5 }, // saloon
  { halfLength: 1.8, halfWidth: 0.8, height: 1.5, mass: 950, share: 3 }, // small hatchback
  { halfLength: 1.75, halfWidth: 0.74, height: 1.85, mass: 950, share: 2 }, // microvan
  { halfLength: 2.35, halfWidth: 0.95, height: 1.75, mass: 1750, share: 2 }, // off-roader
];

/** Mostly white, as on the streets of the region. sRGB with its share. */
export const CAR_COLORS: readonly (readonly [color: number, share: number])[] = [
  [0xeeeeea, 9],
  [0xb9bdc1, 3],
  [0x4a4e54, 3],
  [0x17191c, 3],
  [0x2f4d73, 1],
  [0x7c1f22, 1],
  [0x9a8f78, 1],
  [0x2f5a45, 0.5],
];
