// What has to be on this computer before the game can be shared. Everything is only looked at, nothing is changed.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { installHint } from './tunnel';

const JAVA = 21;

/** Something that is missing, and what to do about it. */
export interface Missing {
  readonly what: string;
  readonly todo: string;
}

export type Found<T> = { readonly found: T } | { readonly missing: Missing };

export function describe(missing: readonly Missing[]): string {
  const items = missing.map(({ what, todo }, i) => `${i + 1}. ${what}\n${todo.replace(/^(?=.)/gm, '   ')}`);
  return `Boshlashdan oldin quyidagilar kerak:\n\n${items.join('\n\n')}\n\nSo'ng yana: npm run share`;
}

// Java

export interface JavaInfo {
  readonly version: number;
  readonly home: string;
}

/** Reads the output of `java -XshowSettings:properties -version`. */
export function readJava(output: string): JavaInfo | null {
  const property = (name: string): string | undefined => output.match(new RegExp(`^\\s*${name.replaceAll('.', '\\.')} = (.+?)\\s*$`, 'm'))?.[1];
  const home = property('java.home');
  // Java 8 called itself 1.8.
  const version = Number(property('java.specification.version')?.replace(/^1\./, ''));
  return home && version ? { version, home } : null;
}

/**
 * The Java to use. JAVA_HOME and PATH come first, because somebody has chosen them. Of the others the oldest that is new
 * enough wins: it is the closest to the version that the server is made for.
 */
export function chooseJava(chosen: readonly (JavaInfo | null)[], others: readonly (JavaInfo | null)[]): JavaInfo | null {
  const good = (java: JavaInfo | null): java is JavaInfo => java !== null && java.version >= JAVA;
  return chosen.find(good) ?? others.filter(good).sort((a, b) => a.version - b.version)[0] ?? null;
}

/** Folders in which installers put one folder for each JDK. */
export function javaFolders(env: Readonly<Record<string, string | undefined>>, home: string): string[] {
  const vendors = ['Java', 'Eclipse Adoptium', 'Amazon Corretto', 'Microsoft', 'Zulu', 'BellSoft'];
  const programs = [env['ProgramFiles'], env['LOCALAPPDATA'] && join(env['LOCALAPPDATA'], 'Programs')];
  return [
    // IntelliJ IDEA downloads them here.
    join(home, '.jdks'),
    ...programs.flatMap((folder) => (folder ? vendors.map((vendor) => join(folder, vendor)) : [])),
    '/usr/lib/jvm',
  ];
}

const EXE = process.platform === 'win32' ? '.exe' : '';

/** Asks a Java about itself. Null when it does not run or has no compiler. */
function askJava(program: string): JavaInfo | null {
  const { stdout, stderr } = spawnSync(program, ['-XshowSettings:properties', '-version'], { encoding: 'utf8' });
  const java = readJava(`${stdout ?? ''}\n${stderr ?? ''}`);
  return java && existsSync(join(java.home, 'bin', `javac${EXE}`)) ? java : null;
}

function subfolders(folder: string): string[] {
  try {
    return readdirSync(folder).map((entry) => join(folder, entry));
  } catch {
    return [];
  }
}

export interface Java {
  /** For the JAVA_HOME of the programs we start. The one of the system stays as it is. */
  readonly home: string;
  readonly program: string;
}

/** A JDK that is new enough, wherever it is. */
export function findJava(folders = javaFolders(process.env, homedir())): Found<Java> {
  const programIn = (home: string): string => join(home, 'bin', `java${EXE}`);
  const javaHome = process.env['JAVA_HOME'];
  const chosen = [...(javaHome ? [programIn(javaHome)] : []), 'java'].map(askJava);
  const java =
    chooseJava(chosen, []) ??
    chooseJava([], folders.flatMap(subfolders).map(programIn).filter((program) => existsSync(program)).map(askJava));
  if (java) return { found: { home: java.home, program: programIn(java.home) } };
  const todo =
    process.platform === 'win32'
      ? 'winget install --id EclipseAdoptium.Temurin.21.JDK\n(JAVA_HOME va PATH o\'zgarishi shart emas)'
      : `https://adoptium.net/temurin/releases/?version=${JAVA}`;
  return { missing: { what: `JDK ${JAVA} yoki yangirog'i topilmadi`, todo } };
}

// cloudflared

export function findCloudflared(): Found<string> {
  const places = [
    process.env['CLOUDFLARED'],
    'cloudflared',
    // Where the installer puts it. A terminal that was open before does not know that folder yet.
    'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
    'C:\\Program Files\\cloudflared\\cloudflared.exe',
  ];
  for (const place of places) if (place && spawnSync(place, ['--version']).status === 0) return { found: place };
  return { missing: { what: 'cloudflared topilmadi', todo: installHint(process.platform) } };
}

// The database

export interface DatabaseSettings {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly user: string;
  readonly password: string;
}

/** The same settings with the same defaults as in the server's application.yml. Null when DB_URL makes no sense. */
export function databaseSettings(env: Readonly<Record<string, string | undefined>>): DatabaseSettings | null {
  const url = (env['DB_URL'] || 'jdbc:postgresql://localhost:5432/game').match(/^jdbc:postgresql:\/\/([^:/?]+)(?::(\d+))?\/([^?]+)/);
  if (!url) return null;
  return {
    host: url[1]!,
    port: Number(url[2] ?? 5432),
    database: decodeURIComponent(url[3]!),
    user: env['DB_USER'] || 'game',
    password: env['DB_PASSWORD'] || 'game',
  };
}

const name = (text: string): string => `"${text.replaceAll('"', '""')}"`;

const HOW = "PostgreSQL administratori (postgres) sifatida pgAdmin'dagi Query Tool yoki psql'da, har qatorni alohida bajaring:";

/** What a failed connection means. `code` is from PostgreSQL or from the network. */
export function explainDatabase(code: string, { host, port, database, user, password }: DatabaseSettings): Missing {
  const where = `${host}:${port}`;
  // Whatever somebody has chosen must not appear on the screen.
  const secret = password === 'game' ? `'game'` : `'<DB_PASSWORD qiymati>'`;
  const createDatabase = `CREATE DATABASE ${name(database)} OWNER ${name(user)};`;
  switch (code) {
    // PostgreSQL does not tell whether the user is missing or the password is wrong.
    case '28P01':
    case '28000':
      return {
        what: `PostgreSQL (${where}) "${user}" foydalanuvchisini kiritmadi`,
        todo:
          `${HOW}\n\n  CREATE ROLE ${name(user)} LOGIN PASSWORD ${secret};\n  ${createDatabase}\n\n` +
          `Agar "${user}" allaqachon bor deyilsa, uning paroli boshqa: parolini DB_PASSWORD o'zgaruvchisida bering.`,
      };
    case '3D000':
      return { what: `PostgreSQL'da (${where}) "${database}" bazasi yo'q`, todo: `${HOW}\n\n  ${createDatabase}` };
    case 'NOT_ALLOWED':
      return {
        what: `"${user}" foydalanuvchisi "${database}" bazasida jadval yarata olmaydi`,
        todo: `"${database}" bazasiga ulanib, administrator sifatida bajaring:\n\n  GRANT USAGE, CREATE ON SCHEMA public TO ${name(user)};`,
      };
    case 'NOT_OURS':
      return {
        what: `"${database}" bazasida boshqa dasturning jadvallari bor, o'yin unga tegmaydi`,
        todo:
          `O'yin uchun alohida baza oching:\n\n  CREATE DATABASE "city_game" OWNER ${name(user)};\n\n` +
          `va DB_URL o'zgaruvchisiga yozing: jdbc:postgresql://${where}/city_game`,
      };
    case 'ECONNREFUSED':
      return {
        what: `PostgreSQL ishlamayapti (${where})`,
        todo: "PostgreSQL xizmatini yoqing (Windows: services.msc). Docker bo'lsa: docker compose up -d",
      };
    default:
      return { what: `PostgreSQL'ga ulanib bo'lmadi (${where}, ${code})`, todo: 'DB_URL, DB_USER va DB_PASSWORD qiymatlarini tekshiring.' };
  }
}

/** Connects the way the server will, and reads only. */
export async function checkDatabase(settings: DatabaseSettings | null): Promise<Missing | null> {
  if (!settings) return { what: "DB_URL noto'g'ri", todo: "Namuna: jdbc:postgresql://localhost:5432/game" };
  const client = new pg.Client({ ...settings, connectionTimeoutMillis: 5000, query_timeout: 5000 });
  // Without a listener a connection that breaks later would end the program.
  client.on('error', () => {});
  try {
    await client.connect();
    const { rows } = await client.query<{ allowed: boolean; ours: boolean; tables: boolean }>(`
      select coalesce(has_schema_privilege(to_regnamespace('public')::oid, 'CREATE'), false) as allowed,
             exists (select from pg_tables where schemaname = 'public' and tablename = 'flyway_schema_history') as ours,
             exists (select from pg_tables where schemaname = 'public') as tables`);
    const { allowed, ours, tables } = rows[0]!;
    if (tables && !ours) return explainDatabase('NOT_OURS', settings);
    return allowed ? null : explainDatabase('NOT_ALLOWED', settings);
  } catch (error) {
    return explainDatabase(codeOf(error), settings);
  } finally {
    await client.end().catch(() => {});
  }
}

function codeOf(error: unknown): string {
  // A name with several addresses, such as localhost, gives one error for each.
  if (error instanceof AggregateError && error.errors.length > 0) return codeOf(error.errors[0]);
  const { code, message } = error as { code?: string; message?: string };
  return code ?? message ?? String(error);
}
