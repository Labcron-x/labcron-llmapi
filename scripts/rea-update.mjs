#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REA_DIR = path.join(REPO_ROOT, 'vendor', 'rea');
const UPSTREAM_FILE = path.join(REPO_ROOT, 'vendor', 'rea.upstream.json');
const REPO_URL = 'https://github.com/morluto/rea.git';
const METHOD =
  'git archive del commit (sin historial). No incluye los submódulos opcionales de third_party/ ' +
  '(binwalk, ghidra-nativeaot, jadx-headless-mcp, unblob, wakaru), que tampoco van en el paquete npm rea-agents.';

const ref = process.argv[2] ?? 'main';
if (!ref.trim() || ref.startsWith('-')) {
  console.error(`Ref inválida: ${ref}`);
  process.exit(1);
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

  rmSync(REA_DIR, { recursive: true, force: true });
  mkdirSync(REA_DIR, { recursive: true });
  const extracted = spawnSync('tar', ['-x', '-f', '-', '-C', REA_DIR], {
    input: archive,
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  if (extracted.status !== 0) {
    throw new Error(`tar terminó con código ${extracted.status ?? 'desconocido'}`);
  }

  const upstream = {
    repo: REPO_URL,
    commit,
    commitDate,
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
