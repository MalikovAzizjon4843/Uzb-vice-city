import { Surface } from '../contracts/world';

/** What the car and the world are doing, in the units of the contracts. */
export interface SoundInput {
  readonly rpm: number;
  /** m/s, without a sign. */
  readonly speed: number;
  /** Change of speed along the car, m/s², positive when it gets faster. */
  readonly acceleration: number;
  /** Sideways speed of the car over the ground, m/s, without a sign. */
  readonly slip: number;
  readonly onGround: boolean;
  readonly surface: Surface;
  readonly rain: number;
  readonly wetness: number;
  readonly dust: number;
  readonly darkness: number;
}

/** Loudness 0..1 of every sound that never stops, and how it is coloured. */
export interface SoundMix {
  /** Playback rate of the engine loops, which are recorded at ENGINE_LOOP_RPM. */
  engineRate: number;
  /** Engine that pulls, and engine that is carried along. */
  enginePull: number;
  engineCoast: number;
  /** Hz. An engine under load sounds brighter. */
  engineCutoff: number;
  tyres: number;
  tyresCutoff: number;
  gravel: number;
  spray: number;
  squeal: number;
  /** Hz */
  squealPitch: number;
  wind: number;
  rain: number;
  city: number;
  birds: number;
  crickets: number;
}

export const ENGINE_LOOP_RPM = 3000;

/** Deceleration at which braking tyres start to squeal, m/s². */
const SQUEAL_BRAKING = 7.5;
/** A normal turn also moves the car a little sideways. */
const SQUEAL_SLIP = 1.4;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const ramp = (from: number, to: number, v: number): number => clamp01((v - from) / (to - from));

/** How hard the engine works, 0..1, guessed from what it achieves against air and rolling resistance. */
export function engineLoad(speed: number, acceleration: number): number {
  return clamp01((acceleration + 0.15 + 0.0004 * speed * speed) / 3);
}

export function mixSound(input: SoundInput): SoundMix {
  const { rpm, speed, acceleration, slip, onGround, surface, rain, wetness, dust, darkness } = input;
  const load = speed < 0.5 && rpm < 1100 ? 0 : engineLoad(speed, acceleration);
  const revs = ramp(800, 6800, rpm);
  const rolling = onGround ? ramp(1, 38, speed) : 0;
  const hard = surface === Surface.Asphalt;
  const loose = surface === Surface.Unpaved || surface === Surface.Ground ? 1 : surface === Surface.Grass ? 0.55 : 0;
  const water = surface === Surface.Water ? 1 : hard ? wetness : wetness * 0.35;
  const sliding = onGround && speed > 2.5 && hard ? Math.max(ramp(SQUEAL_SLIP, 5, slip), ramp(SQUEAL_BRAKING, 11, -acceleration)) : 0;
  // Close to the car nobody hears the birds any more.
  const quiet = 1 - ramp(3, 16, speed);
  const calm = (1 - rain) * (1 - dust);
  return {
    engineRate: Math.max(rpm, 500) / ENGINE_LOOP_RPM,
    enginePull: load * (0.3 + 0.4 * revs),
    engineCoast: (1 - load) * (0.17 + 0.2 * revs),
    engineCutoff: 420 + 1500 * revs + 1900 * load * (0.3 + revs),
    tyres: rolling * (hard ? 0.3 : 0.18),
    tyresCutoff: 260 + 900 * rolling,
    gravel: loose * Math.sqrt(rolling) * 0.5,
    spray: water * Math.sqrt(rolling) * 0.32,
    // Water lets a tyre glide without a sound.
    squeal: sliding * (1 - 0.75 * wetness) * 0.3,
    squealPitch: 780 + 260 * ramp(3, 30, speed),
    wind: ramp(9, 60, speed) ** 1.5 * 0.6 + dust * 0.16,
    rain: Math.sqrt(rain) * 0.34,
    city: (0.1 - 0.05 * darkness) * (1 - 0.4 * rain),
    birds: calm * quiet * (1 - ramp(0.2, 0.6, darkness)) * 0.12,
    crickets: calm * quiet * ramp(0.6, 0.95, darkness) * 0.07,
  };
}

/** Loudness 0..1 of a hit from the change of speed in one frame, or 0 when tyres alone can explain it. */
export function impactStrength(change: number, frameDt: number): number {
  return ramp(1.2 + 14 * frameDt, 16, change) ** 0.6;
}
