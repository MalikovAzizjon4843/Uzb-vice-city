import type { CarSpec } from './carSpec';

// Menus import this file, so it must not load three.js or Rapier.

export interface Car {
  readonly id: string;
  /** Invented. Never the name of a real car. */
  readonly name: string;
  readonly spec: CarSpec;
  /** Both measured in the simulation on dry asphalt. A test compares them with a new run. */
  readonly topSpeedKmh: number;
  /** Seconds. */
  readonly zeroToHundred: number;
}

/** The first one is every player's free car. */
export const CARS: readonly [Car, ...Car[]] = [
  {
    id: 'lochin',
    name: 'Lochin',
    topSpeedKmh: 208,
    zeroToHundred: 6.8,
    spec: {
      mass: 1250,
      centerOfMassY: 0.45,
      inertia: { x: 2080, y: 2260, z: 520 },
      body: {
        halfWidth: 0.9, halfLength: 2.15, floor: 0.25, nose: 0.66, shoulder: 0.88, roof: 1.4,
        cabin: [0.92, 0.2, -0.95, -1.62], extra: 'none', paint: 0xc2410c,
      },
      wheelRadius: 0.33,
      halfTrack: 0.78,
      halfWheelbase: 1.3,
      suspensionRest: 0.3,
      suspensionStiffness: 35,
      suspensionDamping: 4,
      frontDrive: 0.4,
      grip: 1.15,
      roughness: 1,
      maxSteer: 0.6,
      airDrag: 0.48,
      engine: {
        torque: [[800, 130], [2000, 190], [3500, 225], [4800, 220], [6000, 185], [6800, 120]],
        idleRpm: 850,
        shiftUpRpm: 6000,
        redlineRpm: 6800,
        gears: [3.5, 2.1, 1.45, 1.1, 0.88, 0.74],
        reverseGear: 3.3,
        finalDrive: 3.9,
        shiftTime: 0.18,
      },
    },
  },
  {
    // Slow in a straight line, but it turns in the width of a street.
    id: 'chumchuq',
    name: 'Chumchuq',
    topSpeedKmh: 170,
    zeroToHundred: 10.7,
    spec: {
      mass: 880,
      centerOfMassY: 0.46,
      inertia: { x: 1050, y: 1140, z: 310 },
      body: {
        halfWidth: 0.79, halfLength: 1.8, floor: 0.24, nose: 0.72, shoulder: 0.92, roof: 1.48,
        cabin: [0.98, 0.42, -1.2, -1.62], extra: 'none', paint: 0xeab308,
      },
      wheelRadius: 0.29,
      halfTrack: 0.68,
      halfWheelbase: 1.15,
      suspensionRest: 0.28,
      suspensionStiffness: 38,
      suspensionDamping: 4,
      frontDrive: 1,
      grip: 1.18,
      roughness: 1,
      maxSteer: 0.72,
      airDrag: 0.42,
      engine: {
        torque: [[800, 65], [2000, 88], [3500, 104], [4800, 106], [6000, 94], [6600, 70]],
        idleRpm: 900,
        shiftUpRpm: 6000,
        redlineRpm: 6600,
        gears: [3.6, 2.05, 1.4, 1.05, 0.85],
        reverseGear: 3.4,
        finalDrive: 4.1,
        shiftTime: 0.24,
      },
    },
  },
  {
    // Heavy and tall. Grass and dirt slow it down much less than the others.
    id: 'burgut',
    name: "Burg'ut",
    topSpeedKmh: 184,
    zeroToHundred: 8.4,
    spec: {
      mass: 2100,
      centerOfMassY: 0.62,
      inertia: { x: 4150, y: 4500, z: 1150 },
      body: {
        halfWidth: 0.96, halfLength: 2.35, floor: 0.38, nose: 1.0, shoulder: 1.14, roof: 1.86,
        cabin: [0.95, 0.5, -1.75, -2.1], extra: 'rails', paint: 0x3f6b4a,
      },
      wheelRadius: 0.4,
      halfTrack: 0.82,
      halfWheelbase: 1.42,
      suspensionRest: 0.4,
      suspensionStiffness: 28,
      suspensionDamping: 3.6,
      frontDrive: 0.5,
      grip: 1.02,
      roughness: 0.3,
      maxSteer: 0.58,
      airDrag: 0.8,
      engine: {
        torque: [[700, 220], [1600, 420], [2800, 430], [3800, 370], [4600, 270], [5000, 180]],
        idleRpm: 750,
        shiftUpRpm: 4400,
        redlineRpm: 5000,
        gears: [4.2, 2.5, 1.7, 1.25, 1, 0.8],
        reverseGear: 4,
        finalDrive: 3.6,
        shiftTime: 0.24,
      },
    },
  },
  {
    id: 'qoplon',
    name: 'Qoplon',
    topSpeedKmh: 222,
    zeroToHundred: 4.8,
    spec: {
      mass: 1520,
      centerOfMassY: 0.43,
      inertia: { x: 2950, y: 3180, z: 660 },
      body: {
        halfWidth: 0.94, halfLength: 2.35, floor: 0.22, nose: 0.66, shoulder: 0.88, roof: 1.37,
        cabin: [0.85, 0.05, -1.05, -1.85], extra: 'none', paint: 0x1e3a8a,
      },
      wheelRadius: 0.35,
      halfTrack: 0.81,
      halfWheelbase: 1.42,
      suspensionRest: 0.28,
      suspensionStiffness: 42,
      suspensionDamping: 4.5,
      frontDrive: 0.35,
      grip: 1.24,
      roughness: 1,
      maxSteer: 0.56,
      airDrag: 0.68,
      engine: {
        torque: [[800, 240], [1800, 370], [3500, 400], [5000, 370], [6200, 290], [6800, 190]],
        idleRpm: 800,
        shiftUpRpm: 6100,
        redlineRpm: 6800,
        gears: [3.5, 2.2, 1.56, 1.19, 0.94, 0.76],
        reverseGear: 3.3,
        finalDrive: 3.45,
        shiftTime: 0.13,
      },
    },
  },
  {
    id: 'shamol',
    name: 'Shamol',
    topSpeedKmh: 233,
    zeroToHundred: 3.6,
    spec: {
      mass: 1340,
      centerOfMassY: 0.38,
      inertia: { x: 2250, y: 2560, z: 560 },
      body: {
        halfWidth: 0.96, halfLength: 2.15, floor: 0.18, nose: 0.54, shoulder: 0.78, roof: 1.2,
        cabin: [0.72, -0.12, -0.72, -1.7], extra: 'spoiler', paint: 0xb91c1c,
      },
      wheelRadius: 0.34,
      halfTrack: 0.84,
      halfWheelbase: 1.3,
      suspensionRest: 0.24,
      suspensionStiffness: 50,
      suspensionDamping: 5,
      frontDrive: 0.35,
      grip: 1.38,
      roughness: 1.1,
      maxSteer: 0.56,
      airDrag: 0.72,
      engine: {
        torque: [[900, 220], [2500, 350], [4500, 385], [6200, 370], [7400, 300], [8000, 190]],
        idleRpm: 900,
        shiftUpRpm: 7400,
        redlineRpm: 8000,
        gears: [3.3, 2.2, 1.62, 1.26, 1.02, 0.84],
        reverseGear: 3.1,
        finalDrive: 3.9,
        shiftTime: 0.08,
      },
    },
  },
];

/** The default car when the id is missing or unknown. */
export function findCar(id: string | undefined): Car {
  return CARS.find((c) => c.id === id) ?? CARS[0];
}

/** Largest engine power, kW. */
export function enginePowerKw({ engine }: CarSpec): number {
  return Math.max(...engine.torque.map(([rpm, torque]) => (torque * rpm * 2 * Math.PI) / 60 / 1000));
}
