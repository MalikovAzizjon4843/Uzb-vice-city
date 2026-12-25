/**
 * Everything that makes one car different from another. Vehicle space: forward -Z, right +X, and the
 * origin on the road under the middle of the car.
 */
export interface CarSpec {
  readonly mass: number;
  readonly centerOfMassY: number;
  /** Principal moments of inertia about the vehicle axes, kg m². */
  readonly inertia: { readonly x: number; readonly y: number; readonly z: number };
  readonly body: { readonly halfWidth: number; readonly halfLength: number };

  readonly wheelRadius: number;
  /** Distance from the middle to a wheel, sideways. */
  readonly halfTrack: number;
  /** Distance from the middle to an axle, lengthways. */
  readonly halfWheelbase: number;
  /** Spring length without load. */
  readonly suspensionRest: number;
  /** Spring rate and damping of one wheel per kilogram of the whole car, as Rapier wants them. */
  readonly suspensionStiffness: number;
  readonly suspensionDamping: number;

  /** Share of engine force on the front axle, 0..1. */
  readonly frontDrive: number;
  /** Tyre friction on dry asphalt. */
  readonly grip: number;
  /** Largest front wheel angle, at walking speed. */
  readonly maxSteer: number;
  /** Air drag in N per (m/s)². */
  readonly airDrag: number;

  readonly engine: EngineSpec;
}

export interface EngineSpec {
  /** [rpm, N m] pairs with growing rpm. */
  readonly torque: readonly (readonly [number, number])[];
  readonly idleRpm: number;
  readonly shiftUpRpm: number;
  readonly redlineRpm: number;
  readonly gears: readonly number[];
  readonly reverseGear: number;
  readonly finalDrive: number;
  /** Seconds without power during a gear change. */
  readonly shiftTime: number;
}

/** A mid-size saloon, the first car of every player. */
export const STARTER_CAR: CarSpec = {
  mass: 1250,
  centerOfMassY: 0.45,
  inertia: { x: 2080, y: 2260, z: 520 },
  body: { halfWidth: 0.9, halfLength: 2.15 },
  wheelRadius: 0.33,
  halfTrack: 0.78,
  halfWheelbase: 1.3,
  suspensionRest: 0.3,
  suspensionStiffness: 35,
  suspensionDamping: 4,
  frontDrive: 0.4,
  grip: 1.15,
  maxSteer: 0.6,
  airDrag: 0.48,
  engine: {
    torque: [
      [800, 130],
      [2000, 190],
      [3500, 225],
      [4800, 220],
      [6000, 185],
      [6800, 120],
    ],
    idleRpm: 850,
    shiftUpRpm: 6000,
    redlineRpm: 6800,
    gears: [3.5, 2.1, 1.45, 1.1, 0.88, 0.74],
    reverseGear: 3.3,
    finalDrive: 3.9,
    shiftTime: 0.18,
  },
};
