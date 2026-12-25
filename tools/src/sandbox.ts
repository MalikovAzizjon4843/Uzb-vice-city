import { cityOutputDir, readCity } from './paths';
import { buildSandbox } from './sandboxCity';
import { writeCity } from './writeCity';

// Usage: npm run sandbox. Regenerates the made-up test city.
const city = await readCity('sandbox');
const manifest = await writeCity(cityOutputDir(city.id), buildSandbox(city));
const total = manifest.blocks.reduce((sum, b) => sum + b.bytes, 0);
console.log(`${city.id}: ${manifest.blocks.length} blocks, ${(total / 1024).toFixed(1)} KB`);
