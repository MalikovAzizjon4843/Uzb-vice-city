import { describe, expect, it } from 'vitest';
import type { QualityName } from '../src/contracts/quality';
import { QUALITY_LEVELS } from '../src/contracts/quality';
import type { FirstLevel } from '../src/core/quality';
import { AutoQuality, Quality } from '../src/core/quality';

/** Runs for some seconds at a frame time that may depend on the level. */
function run(auto: AutoQuality, seconds: number, ms: (level: string) => number): string[] {
  const seen: string[] = [];
  for (let t = 0; t < seconds * 1000; ) {
    const frame = ms(auto.level);
    t += frame;
    if (auto.frame(frame)) seen.push(auto.level);
  }
  return seen;
}

describe('automatic quality', () => {
  it('climbs on a fast computer and stays there', () => {
    expect(run(new AutoQuality('low'), 120, () => 6)).toEqual(['medium', 'high']);
    expect(run(new AutoQuality('high'), 120, () => 16.7)).toEqual([]);
  });

  it('goes down within seconds when pictures are slow', () => {
    const auto = new AutoQuality('high');
    expect(run(auto, 7, () => 40)).toEqual(['medium']);
    expect(run(auto, 60, () => 40)).toEqual(['low']);
  });

  it('does not swing for ever between two levels', () => {
    const changes = run(new AutoQuality('medium'), 20 * 60, (level) => (level === 'high' ? 30 : 16.7));
    expect(changes.length).toBeLessThanOrEqual(10);
    expect(changes.at(-1)).toBe('medium');
  });

  it('ignores a hidden tab and the few slow frames of a new block', () => {
    let i = 0;
    const auto = new AutoQuality('high');
    expect(run(auto, 60, () => (++i % 40 === 0 ? 120 : i % 500 === 0 ? 5000 : 16))).toEqual([]);
  });
});

describe('chosen quality', () => {
  const first = (level: QualityName, always = false): FirstLevel => ({ level, always });
  const store = (): { getItem(k: string): string | null; setItem(k: string, v: string): void } => {
    const kept = new Map<string, string>();
    return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) };
  };

  it('changes the same object in place, tells about it and is remembered', () => {
    const kept = store(), told: string[] = [];
    const quality = new Quality(kept, first('medium'), (name) => told.push(name));
    const { settings } = quality;
    expect([quality.choice, settings.name]).toEqual(['auto', 'medium']);
    quality.choice = 'low';
    expect(settings).toEqual(QUALITY_LEVELS.low);
    expect(told).toEqual(['low']);
    for (let i = 0; i < 5000; i++) quality.frame(6);
    expect(settings.name).toBe('low');
    const again = new Quality(kept, first('medium'), () => {});
    expect([again.choice, again.settings.name]).toEqual(['low', 'low']);
  });

  it('starts automatic with what it found last time, and works without storage', () => {
    const kept = store();
    const before = new Quality(kept, first('medium'), () => {});
    for (let i = 0; i < 3000; i++) before.frame(6);
    expect(before.settings.name).toBe('high');
    expect(new Quality(kept, first('low'), () => {}).settings.name).toBe('high');
    const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    const quality = new Quality(broken, first('low'), () => {});
    quality.choice = 'high';
    expect(quality.settings.name).toBe('high');
  });

  it('starts at the bottom on every visit of a phone, climbs, and keeps what the player has chosen', () => {
    const kept = store();
    const phone = (): Quality => new Quality(kept, first('low', true), () => {});
    const before = phone();
    for (let i = 0; i < 3000; i++) before.frame(16.7);
    expect(before.settings.name).toBe('high');
    expect(phone().settings.name).toBe('low');
    before.choice = 'medium';
    expect(phone().settings.name).toBe('medium');
  });

  it('asks for less on every lower level', () => {
    const { low, medium, high } = QUALITY_LEVELS;
    for (const key of ['pixelRatio', 'shadowMap', 'shadowRadius', 'trees', 'propDistance', 'cars', 'walkers'] as const) {
      expect(low[key]).toBeLessThan(medium[key]);
      expect(medium[key]).toBeLessThan(high[key]);
    }
  });
});
