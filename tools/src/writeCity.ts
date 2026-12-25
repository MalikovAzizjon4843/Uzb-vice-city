import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { BlockData } from '@game/web/contracts/block';
import { BLOCK_FORMAT_VERSION } from '@game/web/contracts/block';
import { encodeBlock } from '@game/web/contracts/blockCodec';
import type { CityManifest, ManifestBlock, SpawnPoint } from '@game/web/contracts/manifest';
import { blockFileName } from '@game/web/contracts/manifest';

export interface CityOutput {
  readonly cityId: string;
  readonly sourceDate: string;
  readonly attribution: readonly string[];
  readonly spawns: readonly SpawnPoint[];
  readonly blocks: readonly BlockData[];
}

/** Writes manifest.json and blocks/*.bin into `cityDir`, replacing the blocks from an earlier run. */
export async function writeCity(cityDir: string, output: CityOutput): Promise<CityManifest> {
  // Encode first: a bad block must not leave the city half replaced.
  const encoded = output.blocks.map((block) => ({ block, bytes: encodeBlock(block) }));

  const blocksDir = join(cityDir, 'blocks');
  await rm(blocksDir, { recursive: true, force: true });
  await mkdir(blocksDir, { recursive: true });

  const blocks: ManifestBlock[] = [];
  for (const { block, bytes } of encoded) {
    await writeFile(join(blocksDir, blockFileName(block)), bytes);
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
    blocks.push({ bx: block.bx, bz: block.bz, bytes: bytes.length, hash });
  }
  const manifest: CityManifest = {
    cityId: output.cityId,
    formatVersion: BLOCK_FORMAT_VERSION,
    sourceDate: output.sourceDate,
    attribution: output.attribution,
    blocks,
    spawns: output.spawns,
  };
  await writeFile(join(cityDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}
