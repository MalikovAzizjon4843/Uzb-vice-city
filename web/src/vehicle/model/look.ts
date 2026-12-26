import type { BodyShape } from '../carSpec';
import type { Knots } from './curve';

/**
 * What a car looks like, as numbers. The size comes from the BodyShape that the physics uses too. `f` is forward from the
 * middle of the car and `y` up from the road, in metres. No three.js here.
 */
export interface CarLook {
  readonly shape: Pick<BodyShape, 'halfWidth' | 'halfLength' | 'floor' | 'nose' | 'shoulder' | 'roof' | 'cabin'>;
  readonly wheel: WheelLook;
  readonly plan: {
    /** Radius of the corners seen from above, across and along the car. */
    readonly front: readonly [across: number, along: number];
    readonly rear: readonly [across: number, along: number];
    /** How much farther the middle of the bumper reaches than its ends. */
    readonly bow: readonly [front: number, rear: number];
    /** How much narrower the car gets towards its ends, as a share. */
    readonly taper: readonly [front: number, rear: number];
  };
  /** Height of the bonnet, waist and boot in the middle of the car, from the rear to the front. */
  readonly deck: Knots;
  /** How much lower the edge of the deck is than its middle. */
  readonly crown: number;
  /** Ridges above the front and the rear wheels. */
  readonly ridge: readonly [front: number, rear: number];
  /** Lower edge of the body from the rear to the front. */
  readonly sill: Knots;
  /** How far the skin stays behind the outline, by share of the height from the lower to the upper edge. */
  readonly side: Knots;
  readonly front: Knots;
  readonly rear: Knots;
  /** How far the wheel arches stand out. */
  readonly flare: number;
  readonly arch: { readonly gap: number; readonly plastic: boolean };
  readonly cabin: CabinLook;
  /** The gaps between the doors. */
  readonly doors: readonly number[];
  readonly handles: 'chrome' | 'paint' | 'plastic';
  /** Lamps, grilles and plates on the skin of both ends, painted in this order. */
  readonly patches: readonly Patch[];
  readonly plate: { readonly front: number; readonly rear: number };
  /** Lines of the bonnet and the boot lid across the car. */
  readonly lids: { readonly front: number | null; readonly rear: number | null };
  readonly exhausts: readonly (readonly [x: number, y: number, radius: number])[];
  readonly extras: readonly ('rails' | 'wing' | 'lip' | 'roofSpoiler' | 'spareWheel' | 'steps' | 'intakes' | 'splitter' | 'aerial' | 'wiper')[];
}

export interface WheelLook {
  readonly radius: number;
  readonly width: number;
  readonly halfTrack: number;
  readonly halfWheelbase: number;
  /** Share of the radius that the rim takes. */
  readonly rim: number;
  readonly pattern: 'twin' | 'cover' | 'block' | 'mesh' | 'blade';
  readonly dark: boolean;
}

export interface CabinLook {
  /** How much narrower the roof is than the waist, on each side. */
  readonly lean: number;
  /** How much farther forward the middle of the windscreen is than its ends, and the same for the rear window. */
  readonly bow: readonly [front: number, rear: number];
  readonly corner: readonly [front: number, rear: number];
  /** Pieces of glass on a side, as shares of its length. What is between them is a pillar. */
  readonly windows: readonly (readonly [from: number, to: number])[];
  /** Pillars between the doors are black, the others painted. */
  readonly roofPaint: boolean;
  /** Share of the height where the glass begins and ends. */
  readonly glass: readonly [low: number, high: number];
  readonly rearGlass?: readonly [low: number, high: number];
}

export type PatchKind = 'housing' | 'head' | 'tail' | 'brake' | 'reverse' | 'signal' | 'grille' | 'plastic' | 'chrome' | 'reflector' | 'paint';

/** A piece on the skin at one end. `q` is metres along the skin from the middle, so it may run round the corner. */
export interface Patch {
  readonly end: 'front' | 'rear';
  readonly kind: PatchKind;
  readonly q: readonly [inner: number, outer: number];
  /** Lower and upper edge at the inner end, and at the outer one when it differs. */
  readonly y: readonly [low: number, high: number];
  readonly outer?: readonly [low: number, high: number];
  /** Round: `q` and `y` are the box around it. */
  readonly round?: boolean;
  /** Metres above the skin. */
  readonly lift?: number;
  /** Level of detail from which it is there: 0 also far away, 1 near traffic, 2 only the player's car. */
  readonly from?: 0 | 1 | 2;
}
