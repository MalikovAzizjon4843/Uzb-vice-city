// Writes the types of api/openapi.yaml to src/contracts/api.ts.
// The generator still asks for TypeScript 5, so npx keeps it apart from this project's packages.
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const contract = fileURLToPath(new URL('../../api/openapi.yaml', import.meta.url));
const target = fileURLToPath(new URL('../src/contracts/api.ts', import.meta.url));
execSync(`npx -y openapi-typescript@7.13.0 "${contract}" -o "${target}"`, { stdio: 'inherit' });
const text = readFileSync(contract, 'utf8').replaceAll('\r\n', '\n');
const hash = createHash('sha256').update(text).digest('hex');
writeFileSync(target, `// contract sha256 ${hash}\n${readFileSync(target, 'utf8')}`);
