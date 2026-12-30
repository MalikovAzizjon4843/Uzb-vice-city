import { describe, expect, it } from 'vitest';
import { BUSH, FLOWERS } from '../src/world/build/flora';
import { FloraKind, SPECIES, modelAt } from '../src/world/plants/species';

describe('plants of the Ultra level', () => {
  it('names bushes and flowers the same way in the worker and in the renderer', () => {
    expect(FloraKind).toEqual({ Bush: BUSH, Flowers: FLOWERS });
  });

  it('gives a place the same model every time, and uses all models', () => {
    const species = SPECIES[FloraKind.Bush]!;
    const seen = new Set(Array.from({ length: 200 }, (_, i) => modelAt(species, i * 7.3, i * 3.1)));
    expect(modelAt(species, 12.5, 40)).toBe(modelAt(species, 12.5, 40));
    expect([...seen].sort()).toEqual([...species.models]);
  });
});
