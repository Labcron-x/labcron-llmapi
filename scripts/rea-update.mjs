#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR_DIR = path.join(REPO_ROOT, 'vendor');
const REA_DIR = path.join(VENDOR_DIR, 'rea');
const UPSTREAM_FILE = path.join(VENDOR_DIR, 'rea.upstream.json');
const REPO_URL = 'https://github.com/morluto/rea.git';
const STABLE_REF = /^refs\/tags\/(rea-agents-(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/;
const METHOD =
  'git archive del commit (sin historial). No incluye los submódulos opcionales de third_party/ ' +
  '(binwalk, ghidra-nativeaot, jadx-headless-mcp, unblob, wakaru), que tampoco van en el paquete npm rea-agents.';

function latestReleaseRef() {
  const tags = execFileSync('git', ['ls-remote', '--tags', REPO_URL], { encoding: 'utf8' });
  const releases = tags.split(/\r?\n/).flatMap(line => {
    const match = STABLE_REF.exec(line.split('\t')[1] ?? '');
    return match ? [match[1]] : [];
  });
  return releases.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0];
}

const ref = process.argv[2] ?? latestReleaseRef();
if (ref === undefined) {
  console.error('No se encontró ninguna etiqueta estable de REA.');
  process.exit(1);
}
if (!ref.trim() || ref.startsWith('-')) {
  console.error(`Ref inválida: ${ref}`);
  process.exit(1);
}
if (!ref.startsWith('rea-agents-')) {
  console.warn(
    `Aviso: ${ref} no es una etiqueta de publicación de REA. ` +
      'En Windows necesitarás compilar el módulo nativo con MinGW en Linux.',
  );
}

const clone = mkdtempSync(path.join(tmpdir(), 'rea-update-'));
try {
  execFileSync('git', ['clone', '--depth', '1', '--branch', ref, REPO_URL, clone], {
    stdio: 'inherit',
  });

  const commit = execFileSync('git', ['-C', clone, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const commitDate = execFileSync('git', ['-C', clone, 'log', '-1', '--format=%cI'], {
    encoding: 'utf8',
  }).trim();
  const reaPackage = JSON.parse(readFileSync(path.join(clone, 'package.json'), 'utf8'));
  const archive = execFileSync('git', ['-C', clone, 'archive', '--format=tar', 'HEAD'], {
    maxBuffer: 1024 * 1024 * 1024,
  });

  const systemTar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  const tar = process.platform === 'win32' && existsSync(systemTar) ? systemTar : 'tar';
  mkdirSync(VENDOR_DIR, { recursive: true });
  const extractedDir = mkdtempSync(path.join(VENDOR_DIR, '.rea-update-'));
  try {
    const extracted = spawnSync(tar, ['-x', '-f', '-'], {
      cwd: extractedDir,
      input: archive,
      stdio: ['pipe', 'inherit', 'inherit'],
    });
    if (extracted.error) throw extracted.error;
    if (extracted.status !== 0) {
      throw new Error(`tar terminó con código ${extracted.status ?? 'desconocido'}`);
    }
    rmSync(REA_DIR, { recursive: true, force: true });
    renameSync(extractedDir, REA_DIR);
  } finally {
    rmSync(extractedDir, { recursive: true, force: true });
  }

  const upstream = {
    repo: REPO_URL,
    commit,
    commitDate,
    ref,
    version: reaPackage.version,
    license: reaPackage.license,
    copiedAt: new Date().toISOString().slice(0, 10),
    method: METHOD,
  };
  writeFileSync(UPSTREAM_FILE, `${JSON.stringify(upstream, null, 2)}\n`);

  console.log(`vendor/rea actualizado a ${commit.slice(0, 8)} (${reaPackage.version}).`);
  console.log('Siguientes pasos:');
  console.log('  git add -f vendor/rea vendor/rea.upstream.json');
  console.log(`  git commit -m "chore(rea): actualizar copia a ${commit.slice(0, 8)}"`);
  console.log('  npm run rea:build');
} finally {
  rmSync(clone, { recursive: true, force: true });
}
