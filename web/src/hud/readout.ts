/** What the HUD says, kept apart from how it is drawn. */

const MINIMAP_NEAR = 130;
const MINIMAP_FAR = 230;
/** m/s at which the minimap shows its widest view. */
const MINIMAP_FAR_SPEED = 33;
/** km/h above the limit before the HUD warns, so that it does not flicker at the limit. */
const LIMIT_TOLERANCE = 3;

/** Whole km/h, without a sign: the gear already says that the car is reversing. */
export function toKmh(speed: number): number {
  return Math.round(Math.abs(speed) * 3.6);
}

export function gearLabel(gear: number): string {
  if (gear < 0) return 'R';
  return gear === 0 ? 'N' : String(gear);
}

/** `hours` in [0, 24) as HH:MM. */
export function clockLabel(hours: number): string {
  const minutes = Math.floor(hours * 60);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
}

/** A limit of 0 means unknown. */
export function isSpeeding(kmh: number, limit: number): boolean {
  return limit > 0 && kmh > limit + LIMIT_TOLERANCE;
}

/** Metres from the car to the edge of the minimap. A fast car needs to see further. */
export function minimapRadius(speed: number): number {
  const t = Math.min(1, Math.abs(speed) / MINIMAP_FAR_SPEED);
  return MINIMAP_NEAR + (MINIMAP_FAR - MINIMAP_NEAR) * t;
}
