import type { DriveInput } from '../../contracts/vehicle';
import { clamp } from '../math';

/** Whichever presses harder wins. */
export function mergeInput(a: DriveInput, b: DriveInput): DriveInput {
  return {
    throttle: Math.max(a.throttle, b.throttle),
    brake: Math.max(a.brake, b.brake),
    steer: clamp(a.steer + b.steer, -1, 1),
    handbrake: a.handbrake || b.handbrake,
  };
}
