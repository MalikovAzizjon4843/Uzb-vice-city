/** Where the ears are: the camera, seen from above. */
export interface Listener {
  readonly x: number;
  readonly z: number;
  /** Compass heading of the view, radians. */
  readonly heading: number;
}

/** Closer than this a sound does not get louder, metres. */
const NEAR = 6;

/** Loudness 0..1 and stereo place -1..1 of something at a point. Silent from `reach` metres on. */
export function hear(listener: Listener, x: number, z: number, reach: number): { gain: number; pan: number } {
  const dx = x - listener.x;
  const dz = z - listener.z;
  const distance = Math.hypot(dx, dz);
  if (distance >= reach) return { gain: 0, pan: 0 };
  const right = dx * Math.cos(listener.heading) + dz * Math.sin(listener.heading);
  return {
    gain: (NEAR / Math.max(NEAR, distance)) * (1 - distance / reach),
    // Never fully in one ear, and centred when it passes through the listener.
    pan: (0.85 * right) / Math.max(NEAR, distance),
  };
}

interface Placed {
  readonly x: number;
  readonly z: number;
}

/**
 * Gives the nearest things a fixed number of voices. A thing keeps its voice as long as it is among the nearest,
 * so that no engine jumps from one voice to another. Changes `voices` in place.
 */
export function assignVoices<T extends Placed>(voices: (T | null)[], things: readonly T[], listener: Listener, reach: number): void {
  const distance = (t: T): number => Math.hypot(t.x - listener.x, t.z - listener.z);
  const nearest = things
    .filter((t) => distance(t) < reach)
    .sort((a, b) => distance(a) - distance(b))
    .slice(0, voices.length);
  const waiting = new Set(nearest);
  voices.forEach((t, i) => {
    if (t && !waiting.delete(t)) voices[i] = null;
  });
  for (const t of waiting) voices[voices.indexOf(null)] = t;
}
