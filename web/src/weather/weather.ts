import type { WeatherKind, WeatherState } from '../contracts/weather';
import { CLEAR_VISIBILITY } from '../contracts/weather';

interface Target {
  readonly clouds: number;
  readonly rain: number;
  readonly dust: number;
  readonly visibility: number;
}

const TARGETS: Readonly<Record<WeatherKind, Target>> = {
  clear: { clouds: 0.1, rain: 0, dust: 0, visibility: CLEAR_VISIBILITY },
  cloudy: { clouds: 0.75, rain: 0, dust: 0, visibility: CLEAR_VISIBILITY },
  rain: { clouds: 0.95, rain: 0.6, dust: 0, visibility: 520 },
  storm: { clouds: 1, rain: 1, dust: 0, visibility: 380 },
  fog: { clouds: 0.8, rain: 0, dust: 0, visibility: 140 },
  dust: { clouds: 0.45, rain: 0, dust: 1, visibility: 260 },
};

/** What may follow, with its weight. Storms come out of clouds and end in rain, never in a blue sky. */
const NEXT: Readonly<Record<WeatherKind, readonly (readonly [WeatherKind, number])[]>> = {
  clear: [['cloudy', 6], ['dust', 1], ['fog', 1]],
  cloudy: [['clear', 4], ['rain', 3], ['storm', 1], ['fog', 1]],
  rain: [['cloudy', 3], ['clear', 1], ['storm', 1]],
  storm: [['rain', 1], ['cloudy', 1]],
  fog: [['clear', 1], ['cloudy', 1]],
  dust: [['clear', 2], ['cloudy', 1]],
};

/** How long one kind lasts, seconds. A game day is 1440 s. */
const MIN_DURATION = 150;
const MAX_DURATION = 330;
/** Time constants of the changes, seconds. */
const CHANGE_TIME = 9;
const WETTING_TIME = 18;
const DRYING_TIME = 70;
/** Rain falls only from a sky at least this grey. */
const RAIN_CLOUDS = 0.55;
/** Grip lost on a fully wet road. */
const WET_GRIP_LOSS = 0.28;
const FLASH_SECONDS = 0.6;

export interface Weather {
  readonly state: WeatherState;
  /** Heads for another weather. It then lasts as long as any other. */
  set(kind: WeatherKind): void;
  /**
   * Switches to a kind at once and keeps it, so that everybody in a race has the same grip. Null lets the weather
   * go on from there.
   */
  hold(kind: WeatherKind | null): void;
  fixedUpdate(dt: number): void;
}

export interface WeatherOptions {
  /** Stays forever, for tests and screenshots. */
  readonly forced?: WeatherKind | null;
  /** 0..1, like Math.random. */
  readonly random?: () => number;
}

/** Decides the weather. Pure, no three.js. */
export function createWeather({ forced = null, random = Math.random }: WeatherOptions = {}): Weather {
  const between = (min: number, max: number): number => min + (max - min) * random();
  const first = forced ?? 'clear';
  const start = TARGETS[first];
  let held: WeatherKind | null = null;
  const state = {
    kind: first,
    ...start,
    wetness: wetnessOf(start),
    grip: 1,
    lightning: 0,
    strikes: 0,
    strikeDistance: 0,
  };
  // Haze is blended as density: halfway between 900 m and 140 m must already look foggy.
  let density = 1 / start.visibility;
  let left = between(MIN_DURATION, MAX_DURATION);
  let untilStrike = between(4, 14);
  let flashAge = FLASH_SECONDS;

  const updateGrip = (): void => {
    state.grip = 1 - WET_GRIP_LOSS * state.wetness;
  };
  updateGrip();

  const set = (kind: WeatherKind): void => {
    state.kind = kind;
    left = between(MIN_DURATION, MAX_DURATION);
  };

  const strike = (dt: number): void => {
    flashAge += dt;
    if (state.kind === 'storm' && state.rain > 0.5) {
      untilStrike -= dt;
      if (untilStrike <= 0) {
        untilStrike = between(7, 24);
        flashAge = 0;
        state.strikes++;
        state.strikeDistance = between(250, 2800);
      }
    }
    state.lightning = flashAt(flashAge) * (1 - state.strikeDistance / 4000);
  };

  return {
    state,
    set,
    hold(kind) {
      held = kind;
      if (!kind) return set(forced ?? state.kind);
      const target = TARGETS[kind];
      Object.assign(state, target, { kind, wetness: wetnessOf(target) });
      density = 1 / target.visibility;
      updateGrip();
    },
    fixedUpdate(dt) {
      left -= dt;
      if (left <= 0 && !forced && !held) set(pick(NEXT[state.kind], random()));
      const target = TARGETS[state.kind];
      const k = 1 - Math.exp(-dt / CHANGE_TIME);
      state.clouds += (target.clouds - state.clouds) * k;
      state.dust += (target.dust - state.dust) * k;
      const rain = state.clouds > RAIN_CLOUDS ? target.rain : 0;
      state.rain += (rain - state.rain) * k;
      // An exponential never arrives, and a drizzle of 0.1 % would be drawn and heard for ever.
      if (rain === 0 && state.rain < 0.005) state.rain = 0;
      density += (1 / target.visibility - density) * k;
      state.visibility = Math.min(CLEAR_VISIBILITY, 1 / density);

      const wet = Math.min(1, state.rain * 2);
      const time = wet > state.wetness ? WETTING_TIME : DRYING_TIME;
      state.wetness += (wet - state.wetness) * (1 - Math.exp(-dt / time));
      updateGrip();
      strike(dt);
    },
  };
}

/** How wet the ground is after a long time of it. */
function wetnessOf({ rain }: Target): number {
  return rain > 0 ? 1 : 0;
}

/** Two beats, then a fading glow. Never more than that, because fast flicker can hurt some people. */
function flashAt(age: number): number {
  if (age >= FLASH_SECONDS) return 0;
  if (age < 0.07) return 1;
  if (age < 0.15) return 0.25;
  return 0.8 * (1 - (age - 0.15) / (FLASH_SECONDS - 0.15));
}

function pick<T>(options: readonly (readonly [T, number])[], roll: number): T {
  let left = roll * options.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [value, weight] of options) {
    left -= weight;
    if (left < 0) return value;
  }
  return options[options.length - 1]![0];
}
