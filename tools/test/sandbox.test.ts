import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { decodeBlock } from '@game/web/contracts/blockCodec';
import type { CityManifest } from '@game/web/contracts/manifest';
import { assertManifest, blockFileName } from '@game/web/contracts/manifest';
import { BLOCK_SIZE } from '@game/web/contracts/units';
import { cityOutputDir, readCity } from '../src/paths';
import { buildSandbox } from '../src/sandboxCity';
import { writeCity } from '../src/writeCity';

let dir: string;
let manifest: CityManifest;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'city-'));
  manifest = await writeCity(dir, buildSandbox(await readCity('sandbox')));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

it('writes a manifest that matches the files', async () => {
  assertManifest(JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')), 'sandbox');
  expect((await readdir(join(dir, 'blocks'))).sort()).toEqual(manifest.blocks.map(blockFileName).sort());
  for (const b of manifest.blocks) {
    const bytes = new Uint8Array(await readFile(join(dir, 'blocks', blockFileName(b))));
    expect(bytes.length).toBe(b.bytes);
    expect(decodeBlock(bytes)).toMatchObject({ bx: b.bx, bz: b.bz });
  }
});

it('gives every node one place in the whole city', async () => {
  const places = new Map<number, string>();
  let shared = 0;
  for (const b of manifest.blocks) {
    const bytes = new Uint8Array(await readFile(join(dir, 'blocks', blockFileName(b))));
    const seenHere = new Set<number>();
    for (const road of decodeBlock(bytes).roads) {
      const p = road.points;
      for (const [node, x, z] of [
        [road.startNode, p[0]!, p[1]!],
        [road.endNode, p.at(-2)!, p.at(-1)!],
      ] as const) {
        const place = `${b.bx * BLOCK_SIZE + x},${b.bz * BLOCK_SIZE + z}`;
        if (places.has(node) && !seenHere.has(node)) shared++;
        expect(places.get(node) ?? place).toBe(place);
        places.set(node, place);
        seenHere.add(node);
      }
    }
  }
  expect(shared).toBeGreaterThan(0);
});

it('matches the committed sandbox, so run "npm run sandbox" after changing it', async () => {
  const committed = JSON.parse(await readFile(join(cityOutputDir('sandbox'), 'manifest.json'), 'utf8'));
  expect(committed).toEqual(manifest);
});
