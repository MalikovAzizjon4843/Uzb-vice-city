import { describe, expect, it } from 'vitest';
import type { WeatherKind } from '../src/contracts';
import { CLEAR_VISIBILITY, FIXED_DT, WEATHER_KINDS, isWeatherKind } from '../src/contracts';
import type { Weather } from '../src/weather/weather';
import { createWeather } from '../src/weather/weather';

/** Repeatable random numbers. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a * 16807) % 2147483647;
    return a / 2147483647;
  };
}
const run = (weather: Weather, seconds: number, each = (): void => {}): void => {
  for (let i = 0; i < seconds / FIXED_DT; i++) {
    weather.fixedUpdate(FIXED_DT);
    each();
  }
};

describe('weather', () => {
  it('starts clear and dry with full grip', () => {
    const { state } = createWeather();
    expect(state).toMatchObject({ kind: 'clear', rain: 0, wetness: 0, grip: 1, visibility: CLEAR_VISIBILITY });
  });

  it.each(WEATHER_KINDS)('starts at once with a forced %s and keeps it', (kind) => {
    const weather = createWeather({ forced: kind, random: seeded(3) });
    const { rain, visibility, clouds } = weather.state;
    run(weather, 900);
    expect(weather.state.kind).toBe(kind);
    expect(weather.state.rain).toBeCloseTo(rain, 5);
    expect(weather.state.visibility).toBeCloseTo(visibility, 3);
    expect(weather.state.clouds).toBeCloseTo(clouds, 5);
  });

  it('holds a kind at once for a race and goes on from there', () => {
    const weather = createWeather({ random: seeded(5) });
    run(weather, 400);
    weather.hold('storm');
    const { grip, visibility } = weather.state;
    expect(weather.state).toMatchObject({ kind: 'storm', wetness: 1 });
    run(weather, 900);
    expect(weather.state.kind).toBe('storm');
    expect(weather.state.grip).toBeCloseTo(grip, 5);
    expect(weather.state.visibility).toBeCloseTo(visibility, 3);
    weather.hold(null);
    run(weather, 400);
    expect(weather.state.kind).not.toBe('storm');
  });

  it('changes by itself, smoothly, within its limits, and shows every kind in the end', () => {
    const weather = createWeather({ random: seeded(11) });
    const seen = new Set<WeatherKind>();
    const { state } = weather;
    let before = { ...state };
    let worst = 0;
    run(weather, 4 * 3600, () => {
      seen.add(state.kind);
      for (const key of ['clouds', 'rain', 'dust', 'wetness', 'grip', 'lightning'] as const) {
        if (state[key] < 0 || state[key] > 1) throw new Error(`${key} is ${state[key]}`);
        if (key !== 'lightning') worst = Math.max(worst, Math.abs(state[key] - before[key]));
      }
      worst = Math.max(worst, Math.abs(state.visibility - before.visibility) / CLEAR_VISIBILITY);
      before = { ...state };
    });
    expect([...seen].sort()).toEqual([...WEATHER_KINDS].sort());
    expect(worst).toBeLessThan(0.02);
    expect(state.visibility).toBeGreaterThan(100);
  });

  it('brings clouds before rain, wets the road and dries it slower', () => {
    const weather = createWeather({ random: () => 0.5 });
    weather.set('rain');
    run(weather, 3);
    expect(weather.state.clouds).toBeGreaterThan(0.2);
    expect(weather.state.rain).toBe(0);
    run(weather, 90);
    expect(weather.state.rain).toBeGreaterThan(0.5);
    expect(weather.state.wetness).toBeGreaterThan(0.9);
    expect(weather.state.grip).toBeLessThan(0.76);
    weather.set('clear');
    run(weather, 60);
    expect(weather.state.rain).toBe(0);
    expect(weather.state.wetness).toBeGreaterThan(0.3);
  });

  it('has lightning only in a storm, and every flash ends', () => {
    const storm = createWeather({ forced: 'storm', random: seeded(5) });
    let dark = 0;
    let brightest = 0;
    run(storm, 120, () => {
      brightest = Math.max(brightest, storm.state.lightning);
      if (storm.state.lightning === 0) dark++;
    });
    expect(storm.state.strikes).toBeGreaterThan(3);
    expect(brightest).toBeGreaterThan(0.3);
    expect(dark * FIXED_DT).toBeGreaterThan(100);
    const rain = createWeather({ forced: 'rain', random: seeded(5) });
    run(rain, 120);
    expect(rain.state.strikes).toBe(0);
  });

  it('knows its own names', () => {
    expect(isWeatherKind('fog')).toBe(true);
    expect(isWeatherKind('snow')).toBe(false);
    expect(isWeatherKind(null)).toBe(false);
  });
});
