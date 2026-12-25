/**
 * Everything that makes one car different from another. Vehicle space: forward -Z, right +X, and the
 * origin on the road under the middle of the car.
 */
export interface CarSpec {
  readonly mass: number;
  readonly centerOfMassY: number;
  /** Principal moments of inertia about the vehicle axes, kg m². */
  readonly inertia: { readonly x: number; readonly y: number; readonly z: number };
  readonly body: BodyShape;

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
  /**
   * How much of the usual loss of grip and extra drag this car feels off asphalt: 1 for a road car,
   * less for an off-roader.
   */
  readonly roughness: number;
  /** Largest front wheel angle, at walking speed. */
  readonly maxSteer: number;
  /** Air drag in N per (m/s)². */
  readonly airDrag: number;

  readonly engine: EngineSpec;
}

/** Used by the colliders and by the model. Heights from the road, lengths forward from the middle of the car. */
export interface BodyShape {
  readonly halfWidth: number;
  readonly halfLength: number;
  readonly floor: number;
  /** Height of the front edge of the bonnet. */
  readonly nose: number;
  /** Lower edge of the windows. */
  readonly shoulder: number;
  readonly roof: number;
  /** The side view of the cabin: windscreen foot and top, then rear window top and foot. */
  readonly cabin: readonly [frontFoot: number, frontTop: number, rearTop: number, rearFoot: number];
  readonly extra: 'none' | 'rails' | 'spoiler';
  readonly paint: number;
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
