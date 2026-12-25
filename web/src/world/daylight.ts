/** Position of the sun and how dark it is. Pure, no three.js. */

/** Fixed season: late spring, so that days are long but noon shadows are still visible. */
const DECLINATION = (12 * Math.PI) / 180;
const DEG = Math.PI / 180;

export interface Daylight {
  /** Unit vector from the ground to the sun, world axes. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** 0 in full daylight, 1 at night. */
  readonly darkness: number;
  /** 1 while the sun is close to the horizon, 0 at noon and at night. */
  readonly glow: number;
}

export function daylightAt(hours: number, latitude: number): Daylight {
  const hourAngle = ((hours - 12) / 12) * Math.PI;
  const lat = latitude * DEG;
  const y = Math.sin(lat) * Math.sin(DECLINATION) + Math.cos(lat) * Math.cos(DECLINATION) * Math.cos(hourAngle);
  const west = Math.cos(DECLINATION) * Math.sin(hourAngle);
  const north = Math.cos(lat) * Math.sin(DECLINATION) - Math.sin(lat) * Math.cos(DECLINATION) * Math.cos(hourAngle);
  const elevation = Math.asin(y) / DEG;
  return {
    x: -west,
    y,
    z: -north,
    darkness: 1 - smoothstep(-8, 6, elevation),
    glow: smoothstep(-9, -1, elevation) * (1 - smoothstep(3, 18, elevation)),
  };
}

export function smoothstep(from: number, to: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** Any number of hours to [0, 24). */
export function wrapHours(hours: number): number {
  const h = hours % 24;
  // The second step catches -1e-20, which becomes exactly 24.
  return h < 0 ? (h + 24) % 24 : h;
}
