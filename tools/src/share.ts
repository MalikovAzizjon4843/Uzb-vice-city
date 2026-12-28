// Shows the game on a phone: builds it, starts the server with the game and /api on one port of this computer only, and
// opens a temporary https address to that port through a Cloudflare quick tunnel. Ends with Ctrl+C.
import type { ChildProcess } from 'node:child_process';
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { repoRoot } from './paths';
import { qrLines } from './share/qr';
import { installHint, readTunnelLog, tunnelArguments } from './share/tunnel';

const DATABASE_PORT = 5432;
const SERVER_WAIT_MS = 90_000;
const TUNNEL_WAIT_MS = 60_000;

/** A problem that the person at the terminal can solve. */
class Trouble extends Error {}

const running: ChildProcess[] = [];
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
process.on('exit', () => running.forEach((child) => child.kill()));

/** Runs a command to its end. npm and mvn are scripts on Windows, so they need a shell. */
function run(command: string): Promise<void> {
  console.log(`\n> ${command}`);
  return new Promise((resolve, reject) => {
    const child = spawn(command, { cwd: repoRoot, shell: true, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Trouble(`Buyruq bajarilmadi: ${command}`))));
  });
}

function findCloudflared(): string {
  const places = [
    process.env['CLOUDFLARED'],
    'cloudflared',
    // Where the installer puts it. A terminal that was open before does not know that folder yet.
    'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
    'C:\\Program Files\\cloudflared\\cloudflared.exe',
  ];
  for (const place of places) if (place && spawnSync(place, ['--version']).status === 0) return place;
  throw new Trouble(`cloudflared topilmadi. O'rnatish:\n\n  ${installHint(process.platform)}\n\nSo'ng yana: npm run share`);
}

function isOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host: '127.0.0.1', timeout: 2000 });
    const answer = (open: boolean): void => {
      socket.destroy();
      resolve(open);
    };
    socket.on('connect', () => answer(true)).on('error', () => answer(false)).on('timeout', () => answer(false));
  });
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer().on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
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

async function share(): Promise<void> {
  // First, because without it the rest is for nothing.
  const cloudflared = findCloudflared();

  if (!process.env['DB_URL'] && !(await isOpen(DATABASE_PORT))) await run('docker compose up -d --wait');
  await run('npm run build');
  await run('mvn -B -q -f server/pom.xml -DskipTests package');
  if (stopping) return;

  const folder = await mkdtemp(join(tmpdir(), 'game-share-'));
  const serverLog = join(folder, 'server.log');
  const tunnelLog = join(folder, 'tunnel.log');
  const port = await freePort();

  // The same Java that Maven has just used.
  const home = process.env['JAVA_HOME'];
  const java = [home && join(home, 'bin', 'java.exe'), home && join(home, 'bin', 'java')].find((path) => path && existsSync(path)) || 'java';
  start('Server', java, ['-jar', join(repoRoot, 'server/target/server.jar')], serverLog, {
    SERVER_PORT: String(port),
    // Only programs of this computer can connect, so the database and everything else stay where they are, and nobody
    // but the tunnel can claim to pass on a player's address.
    SERVER_ADDRESS: '127.0.0.1',
    FORWARD_HEADERS: 'native',
    WEB_FILES: pathToFileURL(join(repoRoot, 'web/dist/')).href,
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
  start('Tunnel', cloudflared, tunnelArguments(port, config), tunnelLog);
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
