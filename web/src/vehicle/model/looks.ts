import type { Car } from '../cars';
import type { Knots } from './curve';
import type { CabinLook, CarLook, Patch, WheelLook } from './look';

// The five cars of the garage. All shapes are made up for this game and follow no real model.

export type Own = Omit<CarLook, 'shape' | 'wheel'> & { readonly wheel: Pick<WheelLook, 'width' | 'rim' | 'pattern' | 'dark'> };

const SIDE: Knots = [[0, -0.05], [0.12, -0.014], [0.45, 0], [0.7, -0.004], [0.75, -0.02], [1, -0.045]];

const SALOON_CABIN: CabinLook = {
  lean: 0.17, bow: [0.13, 0.09], corner: [0.06, 0.07], roofPaint: true,
  windows: [[0.03, 0.46], [0.49, 0.9]], glass: [0.12, 0.88],
};

export const LOOKS: Readonly<Record<string, Own>> = {
  /** A plain family saloon. */
  lochin: {
    wheel: { width: 0.24, rim: 0.7, pattern: 'twin', dark: false },
    plan: { front: [0.3, 0.3], rear: [0.32, 0.44], bow: [0.12, 0.07], taper: [0.05, 0.05] },
    deck: [[-2.15, 0.885], [-1.95, 0.91], [-1.6, 0.905], [-0.5, 0.89], [0.95, 0.875], [1.5, 0.83], [1.95, 0.735], [2.15, 0.66]],
    crown: 0.055, ridge: [0.022, 0.015],
    sill: [[-2.15, 0.48], [-1.72, 0.46], [-1.1, 0.24], [1.1, 0.24], [1.75, 0.26], [2.15, 0.28]],
    side: SIDE,
    front: [[0, -0.06], [0.12, -0.008], [0.42, 0], [0.55, -0.022], [0.85, -0.045], [1, -0.09]],
    rear: [[0, -0.07], [0.1, -0.008], [0.42, 0], [0.5, -0.045], [0.88, -0.04], [1, -0.06]],
    flare: 0.02, arch: { gap: 0.055, plastic: false },
    cabin: SALOON_CABIN,
    doors: [0.72, -0.28, -1.2], handles: 'paint',
    plate: { front: 0.375, rear: 0.705 }, lids: { front: null, rear: 0.605 },
    patches: [
      { end: 'front', kind: 'grille', q: [-0.4, 0.4], y: [0.5, 0.575], from: 0 },
      { end: 'front', kind: 'chrome', q: [-0.4, 0.4], y: [0.532, 0.542], from: 2 },
      { end: 'front', kind: 'housing', q: [0.42, 1.0], y: [0.5, 0.585], outer: [0.545, 0.625] },
      { end: 'front', kind: 'head', q: [0.47, 0.62], y: [0.516, 0.574], outer: [0.52, 0.58], from: 0 },
      { end: 'front', kind: 'head', q: [0.65, 0.8], y: [0.523, 0.583], outer: [0.533, 0.594], from: 1 },
      { end: 'front', kind: 'signal', q: [0.86, 0.97], y: [0.548, 0.6], outer: [0.556, 0.61], from: 1 },
      { end: 'front', kind: 'plastic', q: [-0.62, 0.62], y: [0.295, 0.37] },
      { end: 'front', kind: 'head', q: [0.68, 0.79], y: [0.32, 0.38], round: true, from: 2 },
      { end: 'rear', kind: 'plastic', q: [-0.66, 0.66], y: [0.48, 0.55] },
      { end: 'rear', kind: 'housing', q: [0.4, 1.14], y: [0.645, 0.795], outer: [0.69, 0.785] },
      { end: 'rear', kind: 'tail', q: [0.415, 1.12], y: [0.735, 0.785], outer: [0.735, 0.775] },
      { end: 'rear', kind: 'brake', q: [0.6, 0.86], y: [0.665, 0.722], outer: [0.678, 0.722], from: 1 },
      { end: 'rear', kind: 'reverse', q: [0.43, 0.575], y: [0.66, 0.722], outer: [0.664, 0.722], from: 1 },
      { end: 'rear', kind: 'signal', q: [0.88, 1.1], y: [0.68, 0.722], outer: [0.7, 0.722], from: 0 },
      { end: 'rear', kind: 'reflector', q: [0.68, 0.82], y: [0.505, 0.527], from: 2 },
    ],
    exhausts: [[0.5, 0.42, 0.032]],
    extras: ['aerial'],
  },

  /** A small upright city car with round lamps. */
  chumchuq: {
    wheel: { width: 0.2, rim: 0.68, pattern: 'cover', dark: false },
    plan: { front: [0.32, 0.34], rear: [0.24, 0.27], bow: [0.13, 0.06], taper: [0.06, 0.04] },
    deck: [[-1.8, 0.94], [-1.2, 0.93], [0.9, 0.915], [1.3, 0.875], [1.62, 0.79], [1.8, 0.71]],
    crown: 0.06, ridge: [0.04, 0.0],
    sill: [[-1.8, 0.41], [-1.45, 0.38], [-0.9, 0.24], [0.9, 0.24], [1.5, 0.26], [1.8, 0.28]],
    side: SIDE,
    front: [[0, -0.05], [0.12, -0.006], [0.4, 0], [0.5, -0.025], [0.82, -0.04], [1, -0.1]],
    rear: [[0, -0.06], [0.1, -0.006], [0.36, 0], [0.44, -0.07], [0.9, -0.085], [1, -0.1]],
    flare: 0.03, arch: { gap: 0.05, plastic: true },
    cabin: {
      lean: 0.13, bow: [0.12, 0.06], corner: [0.06, 0.06], roofPaint: true,
      windows: [[0.03, 0.49], [0.52, 0.83]], glass: [0.12, 0.87], rearGlass: [0.16, 0.84],
    },
    doors: [0.76, -0.2, -0.86], handles: 'plastic',
    plate: { front: 0.36, rear: 0.71 }, lids: { front: null, rear: 0.578 },
    patches: [
      { end: 'front', kind: 'plastic', q: [-0.66, 0.66], y: [0.29, 0.43], outer: [0.29, 0.43] },
      { end: 'front', kind: 'grille', q: [-0.3, 0.3], y: [0.535, 0.58] },
      { end: 'front', kind: 'chrome', q: [0.42, 0.66], y: [0.48, 0.64], round: true, from: 1 },
      { end: 'front', kind: 'head', q: [0.44, 0.64], y: [0.493, 0.627], round: true },
      { end: 'front', kind: 'signal', q: [0.74, 0.86], y: [0.53, 0.58], from: 1 },
      { end: 'rear', kind: 'plastic', q: [-1.2, 1.2], y: [0.41, 0.53] },
      { end: 'rear', kind: 'housing', q: [0.55, 0.81], y: [0.6, 0.865], outer: [0.6, 0.86] },
      { end: 'rear', kind: 'tail', q: [0.565, 0.795], y: [0.77, 0.855], outer: [0.77, 0.85] },
      { end: 'rear', kind: 'signal', q: [0.565, 0.795], y: [0.705, 0.758], from: 0 },
      { end: 'rear', kind: 'reverse', q: [0.565, 0.66], y: [0.612, 0.692], from: 1 },
      { end: 'rear', kind: 'brake', q: [0.675, 0.795], y: [0.612, 0.692], from: 1 },
      { end: 'rear', kind: 'reflector', q: [0.52, 0.64], y: [0.46, 0.485], from: 2 },
    ],
    exhausts: [[0.42, 0.33, 0.026]],
    extras: ['roofSpoiler', 'wiper', 'aerial'],
  },

  /** A square off-roader with a wheel on its back. */
  burgut: {
    wheel: { width: 0.29, rim: 0.6, pattern: 'block', dark: true },
    plan: { front: [0.14, 0.14], rear: [0.2, 0.36], bow: [0.05, 0.03], taper: [0.03, 0.02] },
    deck: [[-2.35, 1.16], [0.9, 1.15], [1.1, 1.13], [2.2, 1.07], [2.35, 1.03]],
    crown: 0.045, ridge: [0.035, 0.0],
    sill: [[-2.35, 0.59], [-1.9, 0.57], [-0.9, 0.38], [0.9, 0.38], [1.9, 0.46], [2.35, 0.5]],
    side: [[0, -0.05], [0.1, -0.02], [0.4, -0.006], [0.62, 0], [0.68, -0.012], [1, -0.022]],
    front: [[0, -0.05], [0.08, 0], [0.34, 0], [0.38, -0.09], [0.9, -0.1], [1, -0.12]],
    rear: [[0, -0.04], [0.06, 0], [0.26, 0], [0.3, -0.18], [0.9, -0.185], [1, -0.19]],
    flare: 0.03, arch: { gap: 0.07, plastic: true },
    cabin: {
      lean: 0.09, bow: [0.05, 0.03], corner: [0.05, 0.05], roofPaint: true,
      windows: [[0.025, 0.34], [0.37, 0.66], [0.7, 0.955]], glass: [0.13, 0.86], rearGlass: [0.2, 0.84],
    },
    doors: [0.82, -0.12, -0.92], handles: 'plastic',
    plate: { front: 0.63, rear: 0.66 }, lids: { front: null, rear: null },
    patches: [
      { end: 'front', kind: 'plastic', q: [-1.12, 1.12], y: [0.5, 0.7] },
      { end: 'front', kind: 'grille', q: [-0.86, 0.86], y: [0.75, 0.955] },
      ...[-0.36, -0.18, 0, 0.18, 0.36].map((q): Patch => ({ end: 'front', kind: 'paint', q: [q - 0.03, q + 0.03], y: [0.765, 0.94], from: 1 })),
      { end: 'front', kind: 'chrome', q: [0.52, 0.72], y: [0.755, 0.95], round: true, from: 1 },
      { end: 'front', kind: 'head', q: [0.535, 0.705], y: [0.77, 0.935], round: true },
      { end: 'front', kind: 'signal', q: [0.75, 0.84], y: [0.77, 0.93], from: 1 },
      { end: 'front', kind: 'head', q: [0.62, 0.76], y: [0.56, 0.64], from: 2 },
      { end: 'rear', kind: 'plastic', q: [-1.1, 1.1], y: [0.59, 0.73] },
      { end: 'rear', kind: 'housing', q: [0.735, 0.925], y: [0.74, 1.09] },
      { end: 'rear', kind: 'tail', q: [0.748, 0.912], y: [0.985, 1.078] },
      { end: 'rear', kind: 'brake', q: [0.748, 0.912], y: [0.905, 0.974], from: 1 },
      { end: 'rear', kind: 'signal', q: [0.748, 0.912], y: [0.828, 0.894], from: 0 },
      { end: 'rear', kind: 'reverse', q: [0.748, 0.912], y: [0.752, 0.817], from: 1 },
      { end: 'rear', kind: 'reflector', q: [0.72, 0.86], y: [0.645, 0.675], from: 2 },
    ],
    exhausts: [[-0.55, 0.52, 0.035]],
    extras: ['rails', 'steps', 'spareWheel', 'wiper'],
  },

  /** A long, wide saloon with one bar of light across its back. */
  qoplon: {
    wheel: { width: 0.27, rim: 0.76, pattern: 'mesh', dark: true },
    plan: { front: [0.26, 0.24], rear: [0.32, 0.48], bow: [0.13, 0.1], taper: [0.04, 0.05] },
    deck: [[-2.35, 0.905], [-2.1, 0.935], [-1.7, 0.92], [-0.5, 0.89], [0.9, 0.875], [1.6, 0.83], [2.15, 0.735], [2.35, 0.66]],
    crown: 0.05, ridge: [0.035, 0.035],
    sill: [[-2.35, 0.47], [-1.85, 0.45], [-1.1, 0.2], [1.1, 0.2], [1.9, 0.21], [2.35, 0.22]],
    side: [[0, -0.05], [0.1, -0.008], [0.22, -0.028], [0.5, -0.01], [0.72, 0], [0.77, -0.022], [1, -0.05]],
    front: [[0, -0.03], [0.1, 0], [0.4, -0.004], [0.62, -0.03], [0.9, -0.04], [1, -0.08]],
    rear: [[0, -0.09], [0.12, -0.01], [0.42, 0], [0.5, -0.06], [0.88, -0.03], [1, -0.05]],
    flare: 0.035, arch: { gap: 0.05, plastic: false },
    cabin: { ...SALOON_CABIN, lean: 0.2, bow: [0.15, 0.11], windows: [[0.03, 0.46], [0.485, 0.87]] },
    doors: [0.62, -0.42, -1.3], handles: 'chrome',
    plate: { front: 0.34, rear: 0.565 }, lids: { front: null, rear: 0.625 },
    patches: [
      { end: 'front', kind: 'grille', q: [-0.52, 0.52], y: [0.25, 0.5], outer: [0.25, 0.5] },
      { end: 'front', kind: 'chrome', q: [-0.52, 0.52], y: [0.5, 0.51], from: 2 },
      { end: 'front', kind: 'grille', q: [0.62, 0.98], y: [0.25, 0.32], outer: [0.25, 0.44], from: 1 },
      { end: 'front', kind: 'housing', q: [0.34, 1.05], y: [0.54, 0.595], outer: [0.57, 0.655] },
      { end: 'front', kind: 'head', q: [0.36, 0.99], y: [0.578, 0.592], outer: [0.628, 0.645] },
      { end: 'front', kind: 'head', q: [0.6, 0.86], y: [0.562, 0.592], outer: [0.576, 0.612], from: 1 },
      { end: 'front', kind: 'signal', q: [0.9, 1.02], y: [0.572, 0.612], outer: [0.576, 0.622], from: 1 },
      { end: 'rear', kind: 'plastic', q: [-0.8, 0.8], y: [0.47, 0.525] },
      { end: 'rear', kind: 'housing', q: [-1.12, 1.12], y: [0.69, 0.815] },
      { end: 'rear', kind: 'tail', q: [-1.1, 1.1], y: [0.772, 0.798] },
      { end: 'rear', kind: 'brake', q: [0.5, 0.82], y: [0.705, 0.757], outer: [0.705, 0.757] },
      { end: 'rear', kind: 'signal', q: [0.84, 1.09], y: [0.705, 0.757], from: 0 },
      { end: 'rear', kind: 'reverse', q: [0.36, 0.48], y: [0.705, 0.757], from: 1 },
      { end: 'rear', kind: 'reflector', q: [0.72, 0.92], y: [0.535, 0.553], from: 2 },
    ],
    exhausts: [[0.52, 0.42, 0.04], [0.64, 0.42, 0.04], [-0.52, 0.42, 0.04], [-0.64, 0.42, 0.04]],
    extras: ['lip', 'aerial', 'splitter'],
  },

  /** A low two-seater with a wing. */
  shamol: {
    wheel: { width: 0.29, rim: 0.78, pattern: 'blade', dark: false },
    plan: { front: [0.4, 0.34], rear: [0.32, 0.42], bow: [0.22, 0.08], taper: [0.08, 0.03] },
    deck: [[-2.15, 0.83], [-1.9, 0.85], [-1.4, 0.82], [0.7, 0.785], [1.3, 0.765], [1.85, 0.65], [2.15, 0.515]],
    crown: 0.045, ridge: [0.075, 0.06],
    sill: [[-2.15, 0.39], [-1.75, 0.37], [-1.1, 0.16], [1.1, 0.16], [1.75, 0.17], [2.15, 0.19]],
    side: [[0, -0.04], [0.1, -0.004], [0.24, -0.04], [0.55, -0.02], [0.8, 0], [0.86, -0.014], [1, -0.05]],
    front: [[0, -0.02], [0.12, 0], [0.5, -0.02], [0.8, -0.05], [1, -0.1]],
    rear: [[0, -0.1], [0.14, -0.02], [0.4, 0], [0.5, -0.05], [0.92, -0.035], [1, -0.05]],
    flare: 0.05, arch: { gap: 0.035, plastic: false },
    cabin: {
      lean: 0.24, bow: [0.2, 0.1], corner: [0.06, 0.08], roofPaint: true,
      windows: [[0.03, 0.6]], glass: [0.13, 0.86], rearGlass: [0.3, 0.9],
    },
    doors: [0.62, -0.62], handles: 'paint',
    plate: { front: 0.265, rear: 0.53 }, lids: { front: null, rear: null },
    patches: [
      { end: 'front', kind: 'grille', q: [-0.42, 0.42], y: [0.2, 0.32] },
      { end: 'front', kind: 'grille', q: [0.52, 0.98], y: [0.2, 0.33], outer: [0.24, 0.37] },
      { end: 'front', kind: 'housing', q: [0.58, 1.12], y: [0.4, 0.44], outer: [0.44, 0.54] },
      { end: 'front', kind: 'head', q: [0.62, 1.08], y: [0.424, 0.438], outer: [0.512, 0.53] },
      { end: 'front', kind: 'head', q: [0.76, 0.96], y: [0.42, 0.448], outer: [0.44, 0.484], from: 1 },
      { end: 'front', kind: 'signal', q: [0.99, 1.09], y: [0.452, 0.49], outer: [0.458, 0.504], from: 1 },
      { end: 'rear', kind: 'plastic', q: [-0.82, 0.82], y: [0.39, 0.465], outer: [0.39, 0.465] },
      { end: 'rear', kind: 'grille', q: [-1.06, 1.06], y: [0.6, 0.75] },
      { end: 'rear', kind: 'tail', q: [0.5, 1.04], y: [0.7, 0.72], outer: [0.722, 0.742] },
      { end: 'rear', kind: 'tail', q: [0.5, 0.57], y: [0.622, 0.7], outer: [0.622, 0.703], from: 1 },
      { end: 'rear', kind: 'brake', q: [0.6, 0.82], y: [0.625, 0.688], outer: [0.632, 0.698] },
      { end: 'rear', kind: 'signal', q: [0.85, 1.03], y: [0.633, 0.7], outer: [0.645, 0.708], from: 0 },
      { end: 'rear', kind: 'reverse', q: [-0.13, 0.13], y: [0.415, 0.445], from: 1 },
      { end: 'rear', kind: 'reflector', q: [0.8, 0.94], y: [0.49, 0.51], from: 2 },
    ],
    exhausts: [[0.3, 0.39, 0.055], [-0.3, 0.39, 0.055]],
    extras: ['wing', 'intakes', 'splitter'],
  },
};

const known = new Map<string, CarLook>();

/** What a car of the garage looks like, with the size that the physics uses. */
export function lookOf({ id, spec }: Car): CarLook {
  let look = known.get(id);
  if (!look) {
    const own = LOOKS[id];
    if (!own) throw new Error(`No look for the car ${id}`);
    const { wheelRadius: radius, halfTrack, halfWheelbase } = spec;
    look = { ...own, shape: spec.body, wheel: { ...own.wheel, radius, halfTrack, halfWheelbase } };
    known.set(id, look);
  }
  return look;
}
