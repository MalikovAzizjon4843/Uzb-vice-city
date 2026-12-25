import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { decodeBlock } from '@game/web/contracts/blockCodec';
import { assertManifest, blockFileName } from '@game/web/contracts/manifest';
import { cityOutputDir, readCity, routesFile } from './paths';
import { buildRoutes } from './routes/buildRoutes';

// Usage: npm run routes -- {cityId}. Finds the race circuits of a converted city on its committed blocks.
const [cityId] = process.argv.slice(2);
if (!cityId) throw new Error('Usage: npm run routes -- {cityId}');

const city = await readCity(cityId);
const dir = cityOutputDir(cityId);
const manifest = assertManifest(JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')), cityId);
const blocks = await Promise.all(
  manifest.blocks.map(async (b) => decodeBlock(new Uint8Array(await readFile(join(dir, 'blocks', blockFileName(b)))))),
);
const routes = buildRoutes(city, blocks);
await mkdir(dirname(routesFile(cityId)), { recursive: true });
await writeFile(routesFile(cityId), `${JSON.stringify(routes)}\n`);
for (const r of routes.races) console.log(`${r.id}: ${r.laps} x ${r.length.toFixed(0)} m, ${r.gates.length} gates`);
