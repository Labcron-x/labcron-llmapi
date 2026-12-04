#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REA_DIR = path.join(REPO_ROOT, 'vendor', 'rea');
const REA_PACKAGE = path.join(REA_DIR, 'package.json');
const REA_SCRIPT = path.join(REA_DIR, 'scripts', 'rea.mjs');

function readReaPackage() {
  try {
    return JSON.parse(readFileSync(REA_PACKAGE, 'utf8'));
  } catch {
    return null;
  }
}

function parseVersion(v) {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : null;
}

function cmp(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

function nodeSatisfies(range, version = process.versions.node) {
  if (!range || !range.trim()) return true;
  const v = parseVersion(version);
  if (!v) return false;
  return range.split('||').some(part => {
    const p = part.trim();
    const op = p.startsWith('>=') ? '>=' : p.startsWith('^') ? '^' : p.startsWith('~') ? '~' : '';
    const base = parseVersion(p.slice(op.length));
    if (!base) return false;
    if (op === '>=') return cmp(v, base) >= 0;
    if (op === '^') return v[0] === base[0] && cmp(v, base) >= 0;
    if (op === '~') return v[0] === base[0] && v[1] === base[1] && cmp(v, base) >= 0;
    return cmp(v, base) === 0;
  });
}

const vendored = existsSync(REA_PACKAGE) && existsSync(REA_SCRIPT);
const built = existsSync(path.join(REA_DIR, 'dist'));
const required = readReaPackage()?.engines?.node ?? null;
const ok = nodeSatisfies(required);

if (process.argv.includes('--check')) {
  console.log(
    JSON.stringify({ vendored, built, node: { current: process.versions.node, required, ok } }),
  );
  process.exit(0);
}

if (!vendored) {
  console.error(`No está la copia de REA en ${REA_DIR}.`);
  process.exit(1);
}

if (!ok) {
  console.error(
    `REA necesita Node ${required}; este equipo tiene ${process.versions.node}. ` +
      'Instala la última de la línea 24 (24.23.0 o más; no la 25, que el router no admite).',
  );
  process.exit(2);
}

function runNpm(args) {
  const result = spawnSync('npm', args, {
    cwd: REA_DIR,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.error) {
    console.error(`No se pudo ejecutar npm: ${result.error.message}`);
    return 1;
  }
  return result.status ?? 1;
}

let code = runNpm(['ci', '--no-audit', '--no-fund']);
if (code === 0) code = runNpm(['run', 'build:cached']);
process.exit(code);
