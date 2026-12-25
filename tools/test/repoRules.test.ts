import { readFile, readdir } from 'node:fs/promises';
import { basename, extname, join, relative } from 'node:path';
import { expect, it } from 'vitest';
import { brand } from '../../web/src/config/brand';
import { readCity, repoRoot } from '../src/paths';

const SOURCE_DIRS = ['web/src', 'tools/src', 'server/src'];
const SOURCE_EXT = new Set(['.ts', '.vue', '.css', '.java', '.sql', '.yml', '.yaml', '.properties']);

async function sources(): Promise<{ path: string; text: string }[]> {
  const found = await Promise.all(
    SOURCE_DIRS.map(async (dir) => {
      const entries = await readdir(join(repoRoot, dir), { recursive: true, withFileTypes: true });
      return entries
        .filter((e) => e.isFile() && SOURCE_EXT.has(extname(e.name)))
        .map((e) => join(e.parentPath, e.name));
    }),
  );
  return Promise.all(
    found.flat().map(async (file) => ({
      path: relative(repoRoot, file).replaceAll('\\', '/'),
      text: (await readFile(file, 'utf8')).toLowerCase(),
    })),
  );
}

const cityIds = (await readdir(join(repoRoot, 'cities')))
  .filter((f) => f.endsWith('.json'))
  .map((f) => basename(f, '.json'));

it('has a valid file for every city', async () => {
  expect(cityIds.length).toBeGreaterThan(0);
  for (const id of cityIds) await readCity(id);
});

it('never names a real city in code', async () => {
  const visible = (await Promise.all(cityIds.map(readCity))).filter((c) => !c.hidden);
  const words = visible.flatMap((c) => [c.id, c.name.toLowerCase()]);
  const hits = (await sources()).flatMap((f) =>
    words.filter((w) => f.text.includes(w)).map((w) => `${f.path}: ${w}`),
  );
  expect(hits).toEqual([]);
});

it('keeps the game name in brand.ts only', async () => {
  const hits = (await sources()).filter((f) => f.text.includes(brand.name.toLowerCase()));
  expect(hits.map((f) => f.path)).toEqual(['web/src/config/brand.ts']);
});
