/** What the race HUD says, kept apart from how it is drawn. */

/** 83450 -> "1:23,4" */
export function raceTime(millis: number): string {
  const tenths = Math.max(0, Math.floor(millis / 100));
  const seconds = Math.floor(tenths / 10);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')},${tenths % 10}`;
}

/** The large text in the middle before and just after the start, or empty. */
export function countdown(untilStart: number, ready: boolean): string {
  if (untilStart > 3000) return ready ? 'Tayyorlaning' : 'Trassaga boryapmiz…';
  if (untilStart > 0) return String(Math.ceil(untilStart / 1000));
  return untilStart > -1200 ? 'Ketdik!' : '';
}
