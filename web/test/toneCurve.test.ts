import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { QUALITY_LEVELS } from '../src/contracts/quality';
import { BUDGETS } from '../src/debug/budget';
import { AutoQuality } from '../src/core/quality';
import { lightOn } from '../src/world/skyPhoto';
import { toLight, toShown } from '../src/world/toneCurve';

describe('light of the Ultra level', () => {
  it('turns painted colours into the light that tone mapping turns back', () => {
    for (const shown of [[0.05, 0.05, 0.05], [0.8, 0.8, 0.8], [0.05, 0.22, 0.55], [0.75, 0.32, 0.14]] as const) {
      const light = toLight(new Color(), new Color().fromArray(shown), 1.2);
      const back = toShown(new Color(), light, 1.2);
      back.toArray().forEach((v, i) => expect(Math.abs(v - shown[i]!)).toBeLessThan(0.02));
    }
  });

  it('gets pi from an even sky on level ground and half of it on a wall', () => {
    const sky = { columns: 64, rows: 16, light: new Array<number>(64 * 16 * 3).fill(1) };
    expect(lightOn(sky, 0, 1, 0)[0]).toBeCloseTo(Math.PI, 1);
    expect(lightOn(sky, 1, 0, 0)[1]).toBeCloseTo(Math.PI / 2, 1);
  });

  it('is never chosen by "auto" and has a budget of its own', () => {
    const auto = new AutoQuality('ultra');
    for (let i = 0; i < 20_000; i++) auto.frame(4);
    expect(auto.level).toBe('high');
    expect(QUALITY_LEVELS.high.realistic).toBe(false);
    expect(BUDGETS.ultra).toEqual({ drawCalls: 600, triangles: 2_500_000 });
    expect(BUDGETS.high).toEqual({ drawCalls: 300, triangles: 1_000_000 });
  });
});
