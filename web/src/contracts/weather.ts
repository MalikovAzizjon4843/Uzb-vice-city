/** Owned by web/src/weather. */
export const WEATHER_KINDS = ['clear', 'cloudy', 'rain', 'storm', 'fog', 'dust'] as const;
export type WeatherKind = (typeof WEATHER_KINDS)[number];

/** Farthest anything is visible in clear air, metres. Blocks are loaded a little farther than this. */
export const CLEAR_VISIBILITY = 900;

/**
 * The weather now, in GameContext.weather. One object for the whole game, changed in place before every
 * simulation step. Everything moves smoothly except `kind`, which names where the weather is heading.
 */
export interface WeatherState {
  readonly kind: WeatherKind;
  /** 0 blue sky, 1 closed grey sky without sun or shadows. */
  readonly clouds: number;
  /** Falling now, 0..1. */
  readonly rain: number;
  /** How brown the air is, 0..1. */
  readonly dust: number;
  /** Distance at which things vanish in the haze, metres, at most CLEAR_VISIBILITY. */
  readonly visibility: number;
  /** Water on the ground, 0..1. Follows the rain and dries slowly. */
  readonly wetness: number;
  /** Multiplies the grip of every tyre. 1 when dry. */
  readonly grip: number;
  /** Brightness of a lightning flash in this moment, 0..1. */
  readonly lightning: number;
  /** Grows by one at every lightning strike. */
  readonly strikes: number;
  /** How far away the last strike was, metres. */
  readonly strikeDistance: number;
}

export function isWeatherKind(value: string | null): value is WeatherKind {
  return (WEATHER_KINDS as readonly (string | null)[]).includes(value);
}
