import { describe, expect, it } from 'vitest';
import { RoadClass } from '../src/contracts';
import { clockLabel, gearLabel, isSpeeding, minimapRadius, toKmh } from '../src/hud/readout';
import { distanceToBlock, roadStyle } from '../src/hud/roadTiles';

describe('HUD readout', () => {
  it('shows speed without a sign, also in reverse', () => {
    expect(toKmh(27.78)).toBe(100);
    expect(toKmh(-5)).toBe(18);
    expect(Object.is(toKmh(-0.01), 0)).toBe(true);
  });

  it('names the gears', () => {
    expect([-1, 0, 1, 5].map(gearLabel)).toEqual(['R', 'N', '1', '5']);
  });

  it('formats the clock and never shows 24:00 or 60 minutes', () => {
    expect(clockLabel(0)).toBe('00:00');
    expect(clockLabel(9.5)).toBe('09:30');
    expect(clockLabel(23.9999)).toBe('23:59');
  });

  it('warns only when the limit is known and clearly broken', () => {
    expect(isSpeeding(200, 0)).toBe(false);
    expect(isSpeeding(62, 60)).toBe(false);
    expect(isSpeeding(64, 60)).toBe(true);
  });

  it('shows more of the map at speed, up to a limit', () => {
    expect(minimapRadius(20)).toBeGreaterThan(minimapRadius(0));
    expect(minimapRadius(-20)).toBe(minimapRadius(20));
    expect(minimapRadius(90)).toBe(minimapRadius(60));
  });
});

describe('minimap roads', () => {
  it('paints bigger roads over smaller ones and paths thin', () => {
    const rank = (c: RoadClass): number => roadStyle({ class: c, width: 8 }).rank;
    expect(rank(RoadClass.Primary)).toBeGreaterThan(rank(RoadClass.Secondary));
    expect(rank(RoadClass.Secondary)).toBeGreaterThan(rank(RoadClass.Residential));
    expect(rank(RoadClass.Residential)).toBeGreaterThan(rank(RoadClass.Footway));
    expect(roadStyle({ class: RoadClass.Footway, width: 9 }).width).toBeLessThan(
      roadStyle({ class: RoadClass.Service, width: 3 }).width,
    );
  });

  it('measures the distance to a block, also with negative indices', () => {
    expect(distanceToBlock({ bx: 0, bz: 0 }, 100, 500)).toBe(0);
    expect(distanceToBlock({ bx: -1, bz: 0 }, 30, 100)).toBe(30);
    expect(distanceToBlock({ bx: 1, bz: 1 }, 509, 508)).toBe(5);
  });
});
