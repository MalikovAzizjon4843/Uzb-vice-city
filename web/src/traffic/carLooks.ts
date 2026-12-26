import type { CarLook, Patch } from '../vehicle/model/look';
import { LOOKS } from '../vehicle/model/looks';
import { CAR_TYPES } from './carTypes';

/** Models of the other cars, in the order of CAR_TYPES. Like those of the garage they follow no real car. */
export const CAR_LOOKS: readonly CarLook[] = [saloon(), hatchback(), microvan(), offRoader()];

function size(type: number): { halfLength: number; halfWidth: number; roof: number } {
  const { halfLength, halfWidth, height } = CAR_TYPES[type]!;
  return { halfLength, halfWidth, roof: height };
}

function saloon(): CarLook {
  const base = LOOKS['lochin']!;
  const patches: readonly Patch[] = [
    { end: 'front', kind: 'grille', q: [-0.46, 0.46], y: [0.46, 0.57], from: 0 },
    { end: 'front', kind: 'head', q: [0.5, 0.9], y: [0.505, 0.6], outer: [0.55, 0.61] },
    { end: 'front', kind: 'signal', q: [0.92, 1.02], y: [0.555, 0.61], from: 1 },
    { end: 'front', kind: 'plastic', q: [-0.62, 0.62], y: [0.295, 0.37], from: 1 },
    { end: 'rear', kind: 'plastic', q: [-0.66, 0.66], y: [0.43, 0.5], from: 1 },
    { end: 'rear', kind: 'tail', q: [0.5, 0.8], y: [0.67, 0.79] },
    { end: 'rear', kind: 'signal', q: [0.83, 1.02], y: [0.68, 0.785] },
    { end: 'rear', kind: 'reverse', q: [0.4, 0.48], y: [0.67, 0.79], from: 1 },
  ];
  return {
    ...base, patches,
    shape: { ...size(0), floor: 0.25, nose: 0.66, shoulder: 0.88, cabin: [0.94, 0.24, -0.92, -1.6] },
    wheel: { ...base.wheel, radius: 0.32, halfTrack: 0.76, halfWheelbase: 1.32 },
    lids: { front: null, rear: null }, extras: [],
  };
}

function hatchback(): CarLook {
  const base = LOOKS['chumchuq']!;
  const patches: readonly Patch[] = [
    { end: 'front', kind: 'plastic', q: [-0.6, 0.6], y: [0.29, 0.42], from: 1 },
    { end: 'front', kind: 'grille', q: [-0.3, 0.3], y: [0.53, 0.59], from: 0 },
    { end: 'front', kind: 'head', q: [0.42, 0.78], y: [0.52, 0.64], outer: [0.57, 0.68] },
    { end: 'front', kind: 'signal', q: [0.8, 0.9], y: [0.58, 0.67], from: 1 },
    { end: 'rear', kind: 'plastic', q: [-0.62, 0.62], y: [0.4, 0.51], from: 1 },
    { end: 'rear', kind: 'tail', q: [0.55, 0.76], y: [0.74, 0.87] },
    { end: 'rear', kind: 'signal', q: [0.55, 0.76], y: [0.64, 0.73] },
  ];
  return {
    ...base, patches,
    shape: { ...size(1), floor: 0.24, nose: 0.72, shoulder: 0.92, cabin: [0.98, 0.42, -1.2, -1.62] },
    wheel: { ...base.wheel, radius: 0.29, halfTrack: 0.69, halfWheelbase: 1.15 },
    lids: { front: null, rear: null }, extras: [],
  };
}

/** A box on small wheels with a short nose. */
function microvan(): CarLook {
  const base = LOOKS['chumchuq']!;
  return {
    ...base,
    shape: { ...size(2), floor: 0.27, nose: 0.86, shoulder: 0.99, cabin: [1.52, 0.98, -1.52, -1.68] },
    wheel: { ...base.wheel, radius: 0.28, halfTrack: 0.64, halfWheelbase: 1.0 },
    plan: { front: [0.2, 0.2], rear: [0.12, 0.12], bow: [0.09, 0.03], taper: [0.05, 0.02] },
    deck: [[-1.75, 0.99], [1.4, 0.98], [1.6, 0.93], [1.75, 0.86]],
    crown: 0.03, ridge: [0, 0],
    sill: [[-1.75, 0.36], [-1.4, 0.32], [-0.8, 0.26], [0.8, 0.26], [1.4, 0.3], [1.75, 0.32]],
    front: [[0, -0.05], [0.12, 0], [0.35, 0], [0.42, -0.03], [0.85, -0.05], [1, -0.09]],
    rear: [[0, -0.04], [0.1, 0], [0.24, 0], [0.3, -0.05], [0.9, -0.05], [1, -0.06]],
    flare: 0.012, arch: { gap: 0.045, plastic: false },
    cabin: {
      lean: 0.09, bow: [0.1, 0.03], corner: [0.06, 0.05], roofPaint: true,
      windows: [[0.03, 0.29], [0.32, 0.62], [0.65, 0.95]], glass: [0.08, 0.7], rearGlass: [0.1, 0.7],
    },
    doors: [0.98, 0.1, -0.86],
    plate: { front: 0.4, rear: 0.56 }, lids: { front: null, rear: null },
    patches: [
      { end: 'front', kind: 'plastic', q: [-0.6, 0.6], y: [0.33, 0.45], from: 1 },
      { end: 'front', kind: 'grille', q: [-0.32, 0.32], y: [0.66, 0.72], from: 0 },
      { end: 'front', kind: 'head', q: [0.38, 0.62], y: [0.62, 0.77] },
      { end: 'front', kind: 'signal', q: [0.64, 0.74], y: [0.63, 0.76], from: 1 },
      { end: 'rear', kind: 'plastic', q: [-0.64, 0.64], y: [0.38, 0.48], from: 1 },
      { end: 'rear', kind: 'tail', q: [0.55, 0.7], y: [0.76, 0.95] },
      { end: 'rear', kind: 'signal', q: [0.55, 0.7], y: [0.64, 0.75] },
    ],
    exhausts: [], extras: [],
  };
}

function offRoader(): CarLook {
  const base = LOOKS['burgut']!;
  const patches: readonly Patch[] = [
    { end: 'front', kind: 'plastic', q: [-1.0, 1.0], y: [0.5, 0.68], from: 1 },
    { end: 'front', kind: 'grille', q: [-0.5, 0.5], y: [0.76, 0.93], from: 0 },
    { end: 'front', kind: 'head', q: [0.54, 0.8], y: [0.79, 0.93] },
    { end: 'front', kind: 'signal', q: [0.82, 0.9], y: [0.79, 0.93], from: 1 },
    { end: 'rear', kind: 'plastic', q: [-1.0, 1.0], y: [0.52, 0.67], from: 1 },
    { end: 'rear', kind: 'tail', q: [0.7, 0.88], y: [0.88, 1.08] },
    { end: 'rear', kind: 'signal', q: [0.7, 0.88], y: [0.75, 0.87] },
  ];
  return {
    ...base, patches,
    shape: { ...size(3), floor: 0.36, nose: 0.96, shoulder: 1.1, cabin: [0.95, 0.45, -1.8, -2.12] },
    wheel: { ...base.wheel, dark: false, radius: 0.37, halfTrack: 0.81, halfWheelbase: 1.42 },
    deck: [[-2.35, 1.12], [0.9, 1.11], [1.1, 1.09], [2.2, 1.0], [2.35, 0.96]],
    plate: { front: 0.6, rear: 0.6 }, extras: ['rails'],
  };
}
