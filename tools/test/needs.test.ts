import { spawnSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { describe as group, expect, it } from 'vitest';
import { checkDatabase, databaseSettings, describe, explainDatabase, judgeJava, readJava } from '../src/share/needs';

group('Java', () => {
  const output = (version: string, home: string): string =>
    `Property settings:\r\n    java.home = ${home}\r\n    java.specification.version = ${version}\r\n\r\nopenjdk version "x"\r\n`;

  it('reads the version and the folder', () => {
    expect(readJava(output('21', 'C:\\Program Files\\Java\\jdk-21'))).toEqual({ version: 21, home: 'C:\\Program Files\\Java\\jdk-21' });
    expect(readJava(output('1.8', '/opt/jre'))?.version).toBe(8);
    expect(readJava('')).toBeNull();
  });

  it('wants a JDK of version 21 or later', () => {
    const java = (version: number): { version: number; home: string } => ({ version, home: '/x' });
    expect(judgeJava(java(21), undefined, true)).toBeNull();
    expect(judgeJava(java(25), undefined, true)).toBeNull();
    expect(judgeJava(java(17), undefined, true)?.what).toContain('17');
    expect(judgeJava(java(21), undefined, false)?.what).toContain('javac');
    expect(judgeJava(null, undefined, false)?.what).toContain('topilmadi');
    // Otherwise a new Java would not help, because the old one is still chosen.
    expect(judgeJava(java(17), 'C:\\old', true)?.todo).toContain('C:\\old');
  });
});

group('database', () => {
  const settings = databaseSettings({})!;

  it('has the defaults of the server and follows its variables', () => {
    expect(settings).toEqual({ host: 'localhost', port: 5432, database: 'game', user: 'game', password: 'game' });
    const own = databaseSettings({ DB_URL: 'jdbc:postgresql://db.local/city?ssl=true', DB_USER: 'me', DB_PASSWORD: 'x' });
    expect(own).toEqual({ host: 'db.local', port: 5432, database: 'city', user: 'me', password: 'x' });
    expect(databaseSettings({ DB_URL: 'mysql://x' })).toBeNull();
  });

  it('prints the SQL that is needed, and none that touches what is there', () => {
    const noUser = explainDatabase('28P01', settings).todo;
    expect(noUser).toContain(`CREATE ROLE "game" LOGIN PASSWORD 'game';`);
    expect(noUser).toContain('CREATE DATABASE "game" OWNER "game";');
    const noDatabase = explainDatabase('3D000', settings).todo;
    expect(noDatabase).toContain('CREATE DATABASE "game" OWNER "game";');
    expect(noDatabase).not.toContain('CREATE ROLE');
    for (const code of ['28P01', '28000', '3D000', 'NOT_ALLOWED', 'NOT_OURS', 'ECONNREFUSED', 'other']) {
      expect(explainDatabase(code, settings).todo).not.toMatch(/\b(DROP|ALTER|DELETE|TRUNCATE)\b/i);
    }
  });

  it('never shows a password that somebody has chosen', () => {
    const todo = explainDatabase('28P01', { ...settings, password: 'my secret', user: 'o"dd' }).todo;
    expect(todo).not.toContain('my secret');
    expect(todo).toContain('"o""dd"');
  });

  /** Answers every connection like a PostgreSQL that refuses it. */
  async function refusing(code: string): Promise<{ port: number; close(): void }> {
    const server = createServer((socket) => {
      socket.on('error', () => {});
      socket.once('data', () => {
        const fields = Buffer.from(`SFATAL\0C${code}\0Mno\0\0`);
        const head = Buffer.alloc(5);
        head.write('E');
        head.writeInt32BE(fields.length + 4, 1);
        socket.end(Buffer.concat([head, fields]));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return { port: (server.address() as AddressInfo).port, close: () => server.close() };
  }

  it('finds out over a real connection what is wrong', async () => {
    for (const code of ['28P01', '3D000']) {
      const server = await refusing(code);
      const at = { ...settings, host: '127.0.0.1', port: server.port };
      expect(await checkDatabase(at)).toEqual(explainDatabase(code, at));
      server.close();
    }
    const gone = await refusing('3D000');
    gone.close();
    const at = { ...settings, host: '127.0.0.1', port: gone.port };
    expect((await checkDatabase(at))?.what).toContain('ishlamayapti');
    expect((await checkDatabase(null))?.what).toContain('DB_URL');
  });
});

it('puts everything that is missing into one numbered list', () => {
  const text = describe([
    { what: 'Birinchi', todo: 'a\n\nb' },
    { what: 'Ikkinchi', todo: 'c' },
  ]);
  expect(text).toContain('1. Birinchi\n   a\n\n   b\n\n2. Ikkinchi\n   c');
});

it('starts the Maven of the repository from any folder', { timeout: 120_000 }, () => {
  const script = fileURLToPath(new URL('../../server/maven.mjs', import.meta.url));
  const { status, stdout } = spawnSync(process.execPath, [script, '--version'], { encoding: 'utf8' });
  expect(status, stdout).toBe(0);
  expect(stdout).toContain('Apache Maven 3.');
});
