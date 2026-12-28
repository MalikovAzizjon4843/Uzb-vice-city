import { describe, expect, it } from 'vitest';
import { readRadiance } from '../src/sky/radiance';
import { packSky, skyFacts, withoutSun } from '../src/sky/skyPhoto';

/** An even sky with a sun at azimuth 90, elevation 45. */
function picture(sun: number): { width: number; height: number; rgb: Float32Array } {
  const width = 256, height = 128, rgb = new Float32Array(width * height * 3).fill(0.5);
  for (let y = 30; y < 34; y++) for (let x = 62; x < 66; x++) rgb.fill(sun, (y * width + x) * 3, (y * width + x) * 3 + 3);
  return { width, height, rgb };
}

describe('sky photos', () => {
  it('reads a run-length encoded Radiance file', () => {
    const width = 8, head = Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X ${width}\n`);
    // Red 128, green eight single values, blue 0, exponent 129: factor 2 / 256.
    const row = [2, 2, 0, width, 128 + width, 128, width, 0, 1, 2, 3, 4, 5, 6, 7, 128 + width, 0, 128 + width, 129];
    const { rgb } = readRadiance(new Uint8Array([...head, ...row]));
    expect([rgb[0], rgb[7 * 3 + 1], rgb[2]]).toEqual([1, 7 / 128, 0]);
  });

  it('finds the sun and takes it out of the light', () => {
    const facts = skyFacts(picture(5000));
    expect(facts.sun.azimuth).toBeCloseTo(90, 0);
    expect(facts.sun.elevation).toBeCloseTo(45, 0);
    expect(Math.max(...withoutSun(picture(5000)).rgb)).toBeLessThanOrEqual(25.01);
  });

  it('packs light so that the shader can turn it back', () => {
    const { bytes } = packSky(picture(9));
    const back = (byte: number): number => {
      const s = byte / 255, v = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      return v / (1 - v);
    };
    expect(back(bytes[0]!)).toBeCloseTo(0.5, 1);
    expect(Math.abs(back(bytes[(32 * 256 + 64) * 3]!) - 9)).toBeLessThan(0.6);
  });
});
