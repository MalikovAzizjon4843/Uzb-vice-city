import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeBlock } from '@game/web/contracts/blockCodec';
import { isDrivable } from '@game/web/contracts/block';
import { listBlocks } from '@game/web/contracts/city';
import { assertManifest, blockFileName } from '@game/web/contracts/manifest';
import { cityOutputDir, readCity, repoRoot } from '../src/paths';
import { findProblems } from './cityRules';

// The committed files of every converted city. They change only when the converter runs.
const cityIds = (await readdir(join(repoRoot, 'cities')))
  .filter((f) => f.endsWith('.json'))
  .map((f) => basename(f, '.json'))
  .filter((id) => existsSync(join(cityOutputDir(id), 'manifest.json')));

describe.each(cityIds)('generated city %s', async (cityId) => {
  const dir = cityOutputDir(cityId);
  const city = await readCity(cityId);
  const manifest = assertManifest(JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')), cityId);
  const files = await Promise.all(
    manifest.blocks.map(async (b) => new Uint8Array(await readFile(join(dir, 'blocks', blockFileName(b))))),
  );
  const blocks = files.map((bytes) => decodeBlock(bytes));

  it('has exactly the files that the manifest lists', async () => {
    expect((await readdir(join(dir, 'blocks'))).sort()).toEqual(manifest.blocks.map(blockFileName).sort());
    manifest.blocks.forEach((b, i) => {
      expect(files[i]!.length).toBe(b.bytes);
      expect(createHash('sha256').update(files[i]!).digest('hex').slice(0, b.hash.length)).toBe(b.hash);
    });
  });

  it('covers the bounds of its config', () => {
    expect(manifest.blocks.map(({ bx, bz }) => ({ bx, bz }))).toEqual(listBlocks(city.bounds));
    expect(manifest.spawns.map((s) => s.id)).toEqual(city.spawns.map((s) => s.id));
    expect(blocks.some((b) => b.roads.some((r) => isDrivable(r.class)))).toBe(true);
  });

  it('keeps the promises of the block format', () => {
    expect(findProblems(blocks)).toEqual([]);
  });

  it('credits the map', () => {
    if (!city.hidden) expect(manifest.attribution).toContain('© OpenStreetMap contributors');
  });
});
