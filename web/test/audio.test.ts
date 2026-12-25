import { describe, expect, it } from 'vitest';
import { Surface } from '../src/contracts';
import { assignVoices, hear } from '../src/audio/hearing';
import type { SoundInput } from '../src/audio/mix';
import { impactStrength, mixSound } from '../src/audio/mix';
import {
  birdsLoop, crash, createRandom, cricketsLoop, engineLoop, horn, scream, thunder,
} from '../src/audio/samples';
import { passingRpm } from '../src/audio/trafficSound';

const input = (over: Partial<SoundInput> = {}): SoundInput => ({
  rpm: 850, speed: 0, acceleration: 0, slip: 0, onGround: true, surface: Surface.Asphalt, rain: 0, wetness: 0,
  dust: 0, darkness: 0, ...over,
});

describe('sound mix', () => {
  it('only idles in a standing car', () => {
    const mix = mixSound(input());
    expect(mix.engineCoast).toBeGreaterThan(0.1);
    for (const key of ['enginePull', 'tyres', 'gravel', 'spray', 'squeal', 'wind', 'rain'] as const) expect(mix[key]).toBe(0);
  });

  it('raises pitch with rpm and loudness with load', () => {
    const cruise = mixSound(input({ rpm: 2500, speed: 15 }));
    const pull = mixSound(input({ rpm: 5000, speed: 15, acceleration: 4 }));
    expect(pull.engineRate).toBeCloseTo(cruise.engineRate * 2);
    expect(pull.enginePull).toBeGreaterThan(cruise.enginePull * 2);
    expect(pull.engineCutoff).toBeGreaterThan(cruise.engineCutoff);
  });

  it('squeals in a slide and under hard braking, but not in a normal turn, on grass or in the air', () => {
    const slide = { speed: 15, slip: 4 };
    expect(mixSound(input(slide)).squeal).toBeGreaterThan(0.1);
    expect(mixSound(input({ speed: 25, acceleration: -10 })).squeal).toBeGreaterThan(0.1);
    expect(mixSound(input({ speed: 15, slip: 0.6 })).squeal).toBe(0);
    expect(mixSound(input({ ...slide, surface: Surface.Grass })).squeal).toBe(0);
    expect(mixSound(input({ ...slide, onGround: false })).squeal).toBe(0);
    expect(mixSound(input({ ...slide, wetness: 1 })).squeal).toBeLessThan(mixSound(input(slide)).squeal / 2);
  });

  it('has birds by day, crickets at night and neither in the rain', () => {
    const [day, night, rain] = [mixSound(input()), mixSound(input({ darkness: 1 })), mixSound(input({ rain: 1, wetness: 1 }))];
    expect(day.birds).toBeGreaterThan(0);
    expect(day.crickets).toBe(0);
    expect(night.birds).toBe(0);
    expect(night.crickets).toBeGreaterThan(0);
    expect(rain.birds).toBe(0);
    expect(rain.rain).toBeGreaterThan(0.2);
  });

  it('stays finite and between 0 and 1 for anything a car can do', () => {
    for (const speed of [0, 5, 60]) for (const acceleration of [-60, 0, 20]) for (const surface of Object.values(Surface)) {
      const mix = mixSound(input({ rpm: 6800, speed, acceleration, surface, slip: 30, rain: 1, wetness: 1, dust: 1 }));
      for (const [key, value] of Object.entries(mix)) {
        expect(Number.isFinite(value), key).toBe(true);
        expect(value, key).toBeGreaterThanOrEqual(0);
        if (!/Rate|Cutoff|Pitch/.test(key)) expect(value, key).toBeLessThanOrEqual(1);
      }
    }
  });

  it('hears a hit, but not hard braking in a slow frame', () => {
    expect(impactStrength(11 * (5 / 60), 5 / 60)).toBe(0);
    expect(impactStrength(11 / 60, 1 / 60)).toBe(0);
    expect(impactStrength(3, 1 / 60)).toBeGreaterThan(0);
    expect(impactStrength(20, 1 / 60)).toBe(1);
  });
});

describe('samples', () => {
  const rate = 24000;
  const random = createRandom(1);
  it.each([
    ['engine under load', engineLoop(rate, true, random), true],
    ['coasting engine', engineLoop(rate, false, random), true],
    ['birds', birdsLoop(rate, random), true],
    ['crickets', cricketsLoop(rate), true],
    ['near thunder', thunder(rate, 1, random), false],
    ['far thunder', thunder(rate, 0, random), false],
    ['crash', crash(rate, random), false],
    ['horn', horn(rate), false],
    ['scream', scream(rate, random), false],
  ])('%s does not clip or click', (_name, samples, loops) => {
    let peak = 0;
    let step = 0;
    for (let i = 0; i < samples.length; i++) {
      peak = Math.max(peak, Math.abs(samples[i]!));
      if (i > 0) step = Math.max(step, Math.abs(samples[i]! - samples[i - 1]!));
    }
    expect(peak).toBeCloseTo(0.9, 5);
    const last = samples[samples.length - 1]!;
    // A loop goes on from its end to its start, a single sound ends in silence.
    if (loops) expect(Math.abs(samples[0]! - last)).toBeLessThanOrEqual(step);
    else expect(Math.abs(last)).toBeLessThan(0.02);
  });
});

describe('sounds around the player', () => {
  const north = { x: 0, z: 0, heading: 0 };
  it('places them left and right of the view and fades them with distance', () => {
    expect(hear(north, 10, 0, 80).pan).toBeGreaterThan(0.5);
    expect(hear(north, -10, 0, 80).pan).toBeLessThan(-0.5);
    expect(hear({ ...north, heading: Math.PI }, 10, 0, 80).pan).toBeLessThan(-0.5);
    expect(hear(north, 0, -10, 80).pan).toBeCloseTo(0);
    expect(hear(north, 0, 10, 80).gain).toBeGreaterThan(hear(north, 0, 30, 80).gain);
    expect(hear(north, 0, 80, 80).gain).toBe(0);
  });

  it('gives voices to the nearest and lets them keep theirs', () => {
    const cars = [50, 10, 30, 20].map((x) => ({ x, z: 0 }));
    const voices: ({ x: number; z: number } | null)[] = [null, null];
    assignVoices(voices, cars, north, 80);
    expect(voices).toEqual([cars[1], cars[3]]);
    cars[1]!.x = 70;
    assignVoices(voices, cars, north, 80);
    expect(voices).toEqual([cars[2], cars[3]]);
    assignVoices(voices, [], north, 80);
    expect(voices).toEqual([null, null]);
  });

  it('keeps passing engines in a believable range', () => {
    for (let v = 0; v < 40; v++) {
      expect(passingRpm(v)).toBeGreaterThanOrEqual(900);
      expect(passingRpm(v)).toBeLessThan(5000);
    }
  });
});
