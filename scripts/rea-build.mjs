#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REA_DIR = path.join(REPO_ROOT, 'vendor', 'rea');
const REA_PACKAGE = path.join(REA_DIR, 'package.json');
const REA_SCRIPT = path.join(REA_DIR, 'scripts', 'rea.mjs');
const UPSTREAM_FILE = path.join(REPO_ROOT, 'vendor', 'rea.upstream.json');
const NATIVE_DIR = 'native/windows/build';
const NATIVE_ARTIFACT = 'rea-windows-x64.node';
const NATIVE_MANIFEST = 'manifest.json';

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
const reaPackage = readReaPackage();
const required = reaPackage?.engines?.node ?? null;
const ok = nodeSatisfies(required);
const nativeDir = path.join(REA_DIR, NATIVE_DIR);
const native = process.platform === 'win32'
  ? existsSync(path.join(nativeDir, NATIVE_ARTIFACT)) && existsSync(path.join(nativeDir, NATIVE_MANIFEST))
  : null;

if (process.argv.includes('--check')) {
  console.log(
    JSON.stringify({ vendored, built, node: { current: process.versions.node, required, ok }, native }),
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

function runNpm(args, cwd = REA_DIR) {
  const result = spawnSync('npm', args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.error) {
    console.error(`No se pudo ejecutar npm: ${result.error.message}`);
    return 1;
  }
  return result.status ?? 1;
}

function restoreWindowsNative(version) {
  const upstream = JSON.parse(readFileSync(UPSTREAM_FILE, 'utf8'));
  // En Windows npm pasa por el shell. Solo se interpola una versión sin metacaracteres.
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)
    || upstream?.ref !== `rea-agents-${version}`) {
    throw new Error('La copia de REA no corresponde a su etiqueta de publicación.');
  }

  const staging = mkdtempSync(path.join(tmpdir(), 'rea-native-'));
  try {
    const packCode = runNpm(['pack', `rea-agents@${version}`, '--pack-destination', '.'], staging);
    if (packCode !== 0) throw new Error(`npm pack terminó con código ${packCode}.`);

    const systemTar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
    const tar = existsSync(systemTar) ? systemTar : 'tar';
    const archiveDir = `package/${NATIVE_DIR}`;
    execFileSync(tar, [
      '-xzf', `rea-agents-${version}.tgz`, `${archiveDir}/${NATIVE_ARTIFACT}`, `${archiveDir}/${NATIVE_MANIFEST}`,
    ], { cwd: staging, stdio: 'inherit' });

    const artifactPath = path.join(staging, archiveDir, NATIVE_ARTIFACT);
    const manifestPath = path.join(staging, archiveDir, NATIVE_MANIFEST);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (manifest?.platform !== 'win32' || manifest.architecture !== 'x64'
      || manifest.packageVersion !== version || manifest.artifact !== NATIVE_ARTIFACT) {
      throw new Error(`El manifiesto del módulo nativo no corresponde a Windows x64 y REA ${version}.`);
    }
    const digest = createHash('sha256').update(readFileSync(artifactPath)).digest('hex');
    if (digest !== manifest.artifactSha256) {
      throw new Error('El SHA-256 del módulo nativo no coincide con el manifiesto.');
    }

    mkdirSync(nativeDir, { recursive: true });
    copyFileSync(artifactPath, path.join(nativeDir, NATIVE_ARTIFACT));
    copyFileSync(manifestPath, path.join(nativeDir, NATIVE_MANIFEST));
    console.log(`Módulo nativo de Windows restaurado desde rea-agents@${version} y validado por SHA-256.`);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

if (native === false) {
  try {
    restoreWindowsNative(reaPackage?.version);
  } catch (error) {
    console.error(
      `No se pudo restaurar el módulo nativo de Windows. ${error.message}\n` +
        'Ejecuta npm run rea:update para traer la última versión publicada de REA.',
    );
    process.exit(3);
  }
}

let code = runNpm(['ci', '--no-audit', '--no-fund']);
if (code === 0) code = runNpm(['run', 'build:cached']);
process.exit(code);
