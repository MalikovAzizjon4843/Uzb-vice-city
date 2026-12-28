// Runs the Maven of this repository in this folder: node server/maven.mjs verify
// The wrapper downloads it once. npm scripts cannot start the wrapper themselves, because its name and the way to call
// it differ between Windows and the others.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const windows = process.platform === 'win32';
const { status, error } = spawnSync(windows ? '.\\mvnw.cmd' : './mvnw', process.argv.slice(2), {
  cwd: fileURLToPath(new URL('.', import.meta.url)),
  stdio: 'inherit',
  // Windows starts .cmd files only through a shell.
  shell: windows,
});
if (error) console.error(error.message);
process.exitCode = status ?? 1;
