import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('has API types made from the current contract (npm run api)', () => {
  const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const hash = createHash('sha256').update(read('../../api/openapi.yaml')).digest('hex');
  expect(read('../src/contracts/api.ts').split('\n')[0]).toBe(`// contract sha256 ${hash}`);
});
