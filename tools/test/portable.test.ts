import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { expect, it } from 'vitest';
import type { DatabaseSettings } from '../src/share/needs';
import { checkDatabase } from '../src/share/needs';
import { portablePrograms, readPort, startPortable } from '../src/share/portable';

const programs = portablePrograms();

async function ask(settings: DatabaseSettings, sql: string): Promise<unknown[]> {
  const client = new pg.Client({ ...settings, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    return (await client.query(sql)).rows;
  } finally {
    await client.end();
  }
}

it('reads the port of a running database', () => {
  expect(readPort('4711\r\nE:/data\r\n1766900000\r\n54321\r\n\r\n127.0.0.1\r\n')).toBe(54321);
  expect(readPort('')).toBeNull();
});

it.runIf(process.platform === 'win32')('has its programs on Windows', () => expect(programs).not.toBeNull());

it.runIf(programs)('keeps the data over a restart and lets in only this computer', { timeout: 120_000 }, async () => {
  const folder = await mkdtemp(join(tmpdir(), 'game database '));
  try {
    const first = await startPortable(folder, programs!);
    try {
      expect(await checkDatabase(first.settings)).toBeNull();
      expect(await checkDatabase({ ...first.settings, password: 'game' })).not.toBeNull();
      expect(await ask(first.settings, 'show listen_addresses')).toEqual([{ listen_addresses: '127.0.0.1' }]);
      const outside = Object.values(networkInterfaces()).flat().find((a) => a && !a.internal && a.family === 'IPv4');
      if (outside) expect((await checkDatabase({ ...first.settings, host: outside.address }))?.what).toContain('ishlamayapti');
      await ask(first.settings, 'create table kept as select 42 as answer');

      // A second start while it runs finds it, and does not stop it.
      const second = await startPortable(folder, programs!);
      expect(second.settings).toEqual(first.settings);
      second.stop();
      expect(await ask(first.settings, 'select answer from kept')).toEqual([{ answer: 42 }]);
    } finally {
      first.stop();
    }
    expect(await checkDatabase(first.settings)).not.toBeNull();

    const killed = await startPortable(folder, programs!);
    // The program that started it is gone, so the next one takes it over and stops it.
    await writeFile(join(folder, 'owner'), '999999999');
    const again = await startPortable(folder, programs!);
    try {
      expect(again.settings).toEqual(killed.settings);
      expect(await ask(again.settings, 'select answer from kept')).toEqual([{ answer: 42 }]);
    } finally {
      again.stop();
    }
    expect(await checkDatabase(again.settings)).not.toBeNull();
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  }
});
