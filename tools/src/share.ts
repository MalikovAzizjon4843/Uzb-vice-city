// Shows the game on a phone: builds it, starts the server with the game and /api on one port of this computer only, and
// opens a temporary https address to that port through a Cloudflare quick tunnel. Ends with Ctrl+C.
import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { repoRoot } from './paths';
import { checkDatabase, databaseSettings, describe, findCloudflared, findJava } from './share/needs';
import type { DatabaseSettings } from './share/needs';
import { freePort } from './share/port';
import { portablePrograms, startPortable } from './share/portable';
import { qrLines } from './share/qr';
import { readTunnelLog, tunnelArguments } from './share/tunnel';

const SERVER_WAIT_MS = 90_000;
const TUNNEL_WAIT_MS = 60_000;

/** A problem that the person at the terminal can solve. */
class Trouble extends Error {}

const running: ChildProcess[] = [];
let stopDatabase = (): void => {};
let stopping = false;
function stop(code: number): void {
  if (stopping) return;
  stopping = true;
  for (const child of running) child.kill();
  process.exitCode = code;
  // The server ends its open requests first. Whoever does not go by then stays behind.
  setTimeout(() => process.exit(code), 3000).unref();
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
// The window was closed.
process.on('SIGHUP', () => stop(0));
process.on('exit', () => {
  running.forEach((child) => child.kill());
  stopDatabase();
});

/** Runs a command to its end. npm is a script on Windows, so it needs a shell. */
function run(command: string, env: NodeJS.ProcessEnv = {}): Promise<void> {
  console.log(`\n> ${command}`);
  return new Promise((resolve, reject) => {
    const child = spawn(command, { cwd: repoRoot, env: { ...process.env, ...env }, shell: true, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Trouble(`Buyruq bajarilmadi: ${command}`))));
  });
}

/** Starts a program that has to go on running, with its output in a file. */
function start(name: string, program: string, args: readonly string[], log: string, env: NodeJS.ProcessEnv = {}): ChildProcess {
  const child = spawn(program, args, { cwd: repoRoot, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const file = createWriteStream(log);
  child.stdout.pipe(file, { end: false });
  child.stderr.pipe(file, { end: false });
  child.on('error', (error) => console.error(`${name}: ${error.message}`));
  child.on('exit', () => {
    if (stopping) return;
    console.error(`\n${name} to'xtab qoldi. Tafsilot: ${log}`);
    stop(1);
  });
  running.push(child);
  return child;
}

async function waitFor(what: string, limit: number, log: string, ready: () => Promise<boolean>): Promise<void> {
  for (const end = Date.now() + limit; Date.now() < end; await sleep(300)) {
    if (stopping) return;
    if (await ready()) return;
  }
  throw new Trouble(`${what} ${limit / 1000} soniyada tayyor bo'lmadi. Tafsilot: ${log}`);
}

function serverVariables({ host, port, database, user, password }: DatabaseSettings): NodeJS.ProcessEnv {
  return { DB_URL: `jdbc:postgresql://${host}:${port}/${database}`, DB_USER: user, DB_PASSWORD: password };
}

async function share(): Promise<void> {
  // First of all and all at once: the build takes minutes, and nobody wants to learn one thing after the other.
  const java = findJava();
  const cloudflared = findCloudflared();
  const settings = databaseSettings(process.env);
  const problem = await checkDatabase(settings);
  // A database that somebody has named has to work. Otherwise ours takes its place.
  const portable = problem && !process.env['DB_URL'] ? portablePrograms() : null;
  const missing = [java, cloudflared].flatMap((need) => ('missing' in need ? [need.missing] : []));
  if (problem && !portable) missing.push(problem);
  if ('missing' in java || 'missing' in cloudflared || missing.length > 0) throw new Trouble(describe(missing));
  console.log(`Java: ${java.found.home}`);

  let database = settings!;
  if (portable) {
    const own = await startPortable(join(repoRoot, 'data/postgres'), portable);
    stopDatabase = own.stop;
    database = own.settings;
  }
  console.log(`Baza: ${portable ? "o'yinning o'z PostgreSQL'i (data/postgres), " : ''}${database.host}:${database.port}`);
  if (stopping) return;

  await run('npm run build');
  await run('node server/maven.mjs -B -q -DskipTests package', { JAVA_HOME: java.found.home });
  if (stopping) return;

  const folder = await mkdtemp(join(tmpdir(), 'game-share-'));
  const serverLog = join(folder, 'server.log');
  const tunnelLog = join(folder, 'tunnel.log');
  const port = await freePort();

  start('Server', java.found.program, ['-jar', join(repoRoot, 'server/target/server.jar')], serverLog, {
    SERVER_PORT: String(port),
    // Only programs of this computer can connect, so the database and everything else stay where they are, and nobody
    // but the tunnel can claim to pass on a player's address.
    SERVER_ADDRESS: '127.0.0.1',
    FORWARD_HEADERS: 'native',
    WEB_FILES: pathToFileURL(join(repoRoot, 'web/dist/')).href,
    ...(portable ? serverVariables(database) : {}),
  });
  console.log('\nServer ochilmoqda…');
  const local = `http://127.0.0.1:${port}`;
  await waitFor('Server', SERVER_WAIT_MS, serverLog, async () => {
    try {
      return (await fetch(`${local}/actuator/health`)).ok;
    } catch {
      return false;
    }
  });
  if (stopping) return;

  const config = join(folder, 'empty.yml');
  await writeFile(config, '');
  start('Tunnel', cloudflared.found, tunnelArguments(port, config), tunnelLog);
  console.log('Internetga havola olinmoqda…');
  let url: string | null = null;
  await waitFor('Tunnel', TUNNEL_WAIT_MS, tunnelLog, async () => {
    const news = readTunnelLog(await readFile(tunnelLog, 'utf8').catch(() => ''));
    url = news.url;
    return news.connected;
  });
  if (stopping || !url) return;

  console.log(`\n${qrLines(url).join('\n')}\n\n  Havola:          ${url}\n  Shu kompyuterda: ${local}\n`);
  console.log("Havolani bilgan har kim o'yinga kira oladi. U faqat shu oyna ochiq turganda ishlaydi, to'xtatish: Ctrl+C");
}

share().catch((error: unknown) => {
  if (!stopping) console.error(error instanceof Trouble ? `\n${error.message}` : error);
  stop(1);
});
