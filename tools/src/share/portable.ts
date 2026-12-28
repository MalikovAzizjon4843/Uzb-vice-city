// A PostgreSQL of our own for computers without a database for the game. Its programs come with npm, its data lies in a
// folder that git ignores, and only this computer can connect. No other PostgreSQL is touched.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import pg from 'pg';
import type { DatabaseSettings } from './needs';
import { freePort } from './port';

const HOST = '127.0.0.1';
const NAME = 'game';

export interface Programs {
  readonly initdb: string;
  readonly control: string;
}

export interface PortableDatabase {
  readonly settings: DatabaseSettings;
  /** Returns when the data is safely on the disk. Works while the program is ending as well. */
  stop(): void;
}

/** Null on systems for which npm has not installed the programs: so far everything but Windows. */
export function portablePrograms(): Programs | null {
  try {
    const bin = join(dirname(createRequire(import.meta.url).resolve('@embedded-postgres/windows-x64')), '../native/bin');
    const programs = { initdb: join(bin, 'initdb.exe'), control: join(bin, 'pg_ctl.exe') };
    return existsSync(programs.initdb) && existsSync(programs.control) ? programs : null;
  } catch {
    return null;
  }
}

/** The port in `postmaster.pid`, the file that a running PostgreSQL keeps in its data folder. */
export function readPort(pidFile: string): number | null {
  return Number(pidFile.split(/\r?\n/)[3]) || null;
}

/** Whether the program that started the database is still there to stop it. */
async function hasOwner(file: string): Promise<boolean> {
  try {
    process.kill(Number(await readFile(file, 'utf8')), 0);
    return true;
  } catch {
    return false;
  }
}

/** Starts the database that lives in this folder, and makes it first if there is none. */
export async function startPortable(folder: string, { initdb, control }: Programs): Promise<PortableDatabase> {
  const data = join(folder, 'cluster');
  const passwordFile = join(folder, 'password');
  const ownerFile = join(folder, 'owner');
  const log = join(folder, 'postgres.log');
  await mkdir(folder, { recursive: true });

  if (!existsSync(data)) {
    // Made aside and then renamed, so that an interrupted start never leaves half a database.
    const draft = join(folder, 'draft');
    await rm(draft, { recursive: true, force: true });
    await writeFile(passwordFile, randomBytes(24).toString('hex'), { mode: 0o600 });
    const made = spawnSync(
      initdb,
      ['-D', draft, '-U', NAME, '-A', 'scram-sha-256', `--pwfile=${passwordFile}`, '-E', 'UTF8']
        .concat('--locale=C', '--locale-provider=builtin', '--builtin-locale=C.UTF-8'),
      { encoding: 'utf8' },
    );
    if (made.status !== 0) throw new Error(`initdb: ${made.stderr || made.error?.message}`);
    await rename(draft, data);
  }

  const running = spawnSync(control, ['status', '-D', data], { stdio: 'ignore' }).status === 0;
  // Left behind by a program that was killed, it is ours now.
  const shared = running && (await hasOwner(ownerFile));
  let port = running ? readPort(await readFile(join(data, 'postmaster.pid'), 'utf8')) : null;
  if (port === null) {
    port = await freePort();
    // Without "ignore" the database would hold on to our pipes and this call would never return.
    const { status } = spawnSync(control, ['start', '-w', '-D', data, '-l', log, '-o', `-p ${port} -c listen_addresses=${HOST}`], {
      stdio: 'ignore',
    });
    if (status !== 0) throw new Error(`pg_ctl start: ${log}`);
  }
  if (!shared) await writeFile(ownerFile, String(process.pid));

  const stop = (): void => {
    if (!shared) spawnSync(control, ['stop', '-w', '-m', 'fast', '-D', data], { stdio: 'ignore' });
  };
  try {
    const settings = { host: HOST, port, database: NAME, user: NAME, password: (await readFile(passwordFile, 'utf8')).trim() };
    const client = new pg.Client({ ...settings, database: 'postgres', connectionTimeoutMillis: 5000 });
    client.on('error', () => {});
    try {
      await client.connect();
      const { rowCount } = await client.query('select from pg_database where datname = $1', [NAME]);
      if (!rowCount) await client.query(`create database ${NAME}`);
    } finally {
      await client.end().catch(() => {});
    }
    return { settings, stop };
  } catch (error) {
    stop();
    throw error;
  }
}
