import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { QUALITY_LEVELS } from '../src/contracts/quality';
import { BUDGETS } from '../src/debug/budget';
import { AutoQuality } from '../src/core/quality';
import { lightOn } from '../src/world/skyPhoto';
import { toLight } from '../src/world/toneCurve';

/** The tone mapping of three.js, for one grey. */
function aces(light: number, exposure: number): number {
  const v = (light * exposure) / 0.6;
  return (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
}

describe('light of the Ultra level', () => {
  it('turns painted colours into the light that tone mapping turns back', () => {
    for (const shown of [0.05, 0.2, 0.5, 0.8]) {
      const light = toLight(new Color(), new Color().setRGB(shown, shown, shown), 1.2);
      expect(aces(light.g, 1.2)).toBeCloseTo(shown, 1);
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
