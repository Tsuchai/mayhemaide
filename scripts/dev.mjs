import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const SRC_DIR = path.join(ROOT, 'app', 'src');
const CURATED_DIR = path.join(ROOT, 'data', 'curated');

let tsTimer = null;
let dataTimer = null;
let tsRunning = false;
let dataRunning = false;
let tsQueued = false;
let dataQueued = false;

function runNpmScript(scriptName, label) {
  return new Promise((resolve) => {
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const child = spawn(npmCmd, ['run', scriptName], {
      cwd: ROOT,
      stdio: 'inherit',
      shell: process.platform === 'win32'
    });
    child.on('close', (code) => {
      if (code === 0) {
        console.log(`[dev] ${label} complete.`);
      } else {
        console.error(`[dev] ${label} failed (exit ${code}).`);
      }
      resolve();
    });
  });
}

async function triggerTsBuild() {
  if (tsRunning) {
    tsQueued = true;
    return;
  }
  tsRunning = true;
  console.log('[dev] Detected src/ change -> rebuilding TypeScript & assets...');
  await runNpmScript('build:ts', 'TypeScript build');
  tsRunning = false;
  if (tsQueued) {
    tsQueued = false;
    void triggerTsBuild();
  }
}

async function triggerDataSync() {
  if (dataRunning) {
    dataQueued = true;
    return;
  }
  dataRunning = true;
  console.log('[dev] Detected data/curated/ change -> regenerating data/bundle.json...');
  await runNpmScript('sync:data:offline', 'Data bundle sync');
  console.log('[dev] Ready: press Ctrl+R in the app to see updated data (debug native build).');
  dataRunning = false;
  if (dataQueued) {
    dataQueued = false;
    void triggerDataSync();
  }
}

function schedule(kind) {
  if (kind === 'ts') {
    clearTimeout(tsTimer);
    tsTimer = setTimeout(() => void triggerTsBuild(), 150);
  } else {
    clearTimeout(dataTimer);
    dataTimer = setTimeout(() => void triggerDataSync(), 150);
  }
}

console.log('[dev] Watching src/ and data/curated/ for changes (Ctrl+C to stop)...');

fs.watch(SRC_DIR, { recursive: true }, (_event, filename) => {
  if (!filename) return;
  schedule('ts');
});

fs.watch(CURATED_DIR, { recursive: true }, (_event, filename) => {
  if (!filename || !filename.endsWith('.json')) return;
  schedule('data');
});
