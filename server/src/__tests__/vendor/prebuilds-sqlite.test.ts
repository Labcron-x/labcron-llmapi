import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isObsoletePrebuild, updatePrebuilds } from '../../../../scripts/prebuilds-sqlite.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../../..', import.meta.url));
const PLATFORMS = ['win32-x64', 'win32-arm64', 'darwin-arm64', 'darwin-x64', 'linux-x64', 'linux-arm64'];
const UPDATE_COMMAND = 'Corre: node scripts/prebuilds-sqlite.mjs';

it('incluye los seis binarios de la versión fijada y sus SHA-256', async () => {
  const lock = JSON.parse(await readFile(path.join(REPO_ROOT, 'package-lock.json'), 'utf8'));
  const version = lock.packages?.['node_modules/better-sqlite3']?.version;
  expect(version, UPDATE_COMMAND).toBeTruthy();

  const dir = path.join(REPO_ROOT, 'vendor', 'prebuilds');
  const files = await readdir(dir);
  const names = PLATFORMS.map(platform => `better-sqlite3-v${version}-node-v127-${platform}.tar.gz`);
  expect(names.filter(name => !files.includes(name)), `Faltan binarios de la versión ${version}. ${UPDATE_COMMAND}`).toEqual([]);
  expect(files.filter(name => isObsoletePrebuild(name, version)), UPDATE_COMMAND).toEqual([]);

  const readme = await readFile(path.join(dir, 'README.md'), 'utf8');
  const table = readme.match(/<!-- prebuilds:inicio -->([\s\S]*?)<!-- prebuilds:fin -->/)?.[1] ?? '';
  const rows = new Map(Array.from(table.matchAll(/^\| ([^|]+) \| (\d+) \| ([a-f0-9]{64}) \|\r?$/gm),
    ([, name, size, sha256]) => [name, { size: Number(size), sha256 }]));
  for (const name of names) {
    const bytes = await readFile(path.join(dir, name));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    expect(rows.get(name), `${name}. ${UPDATE_COMMAND}`).toEqual({ size: bytes.length, sha256 });
  }
});

describe('actualización de binarios sin red', () => {
  const version = '12.10.0';
  const oldArchive = 'better-sqlite3-v12.10.0-rc.1-node-v127-win32-x64.tar.gz';
  const currentArchive = 'better-sqlite3-v12.10.0-electron-v143-win32-x64.tar.gz';
  const api = `https://api.github.com/repos/WiseLibs/better-sqlite3/releases/tags/v${version}`;
  const initialReadme = '# Binarios\n\n<!-- prebuilds:inicio -->\ntabla anterior\n<!-- prebuilds:fin -->\n\nTexto final.\n';
  const files = PLATFORMS.map(platform => {
    const name = `better-sqlite3-v${version}-node-v127-${platform}.tar.gz`;
    const body = Buffer.from(`binario ficticio para ${platform}`);
    const sha256 = createHash('sha256').update(body).digest('hex');
    const asset = { name, digest: `sha256:${sha256}`, browser_download_url: `https://example.test/${name}` };
    return { asset, body, sha256 };
  });
  let root: string;
  let dir: string;

  function mockRelease(assets = files.map(file => file.asset)) {
    const fetch = vi.fn(async (url: string) => {
      if (url === api) return Response.json({ assets });
      const file = files.find(({ asset }) => asset.browser_download_url === url);
      if (!file) throw new Error(`URL inesperada: ${url}`);
      return new Response(file.body);
    });
    vi.stubGlobal('fetch', fetch);
    return fetch;
  }

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'prebuilds-sqlite-test-'));
    dir = path.join(root, 'vendor', 'prebuilds');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(root, 'package-lock.json'), JSON.stringify({ packages: { 'node_modules/better-sqlite3': { version } } }));
    await writeFile(path.join(dir, 'README.md'), initialReadme);
    await writeFile(path.join(dir, oldArchive), 'binario anterior');
    await writeFile(path.join(dir, currentArchive), 'binario de la versión actual');
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  });

  it('verifica los digests, registra tamaño y SHA-256 y retira la versión anterior', async () => {
    vi.stubEnv('GITHUB_TOKEN', 'token-de-prueba');
    const fetch = mockRelease();
    await updatePrebuilds(root);

    expect(fetch).toHaveBeenNthCalledWith(1, api, { headers: { Authorization: 'Bearer token-de-prueba' } });
    expect(fetch).toHaveBeenCalledTimes(7);
    const entries = await readdir(dir);
    const readme = await readFile(path.join(dir, 'README.md'), 'utf8');
    const table = ['| Archivo | Tamaño (bytes) | SHA-256 |', '| --- | ---: | --- |'];
    for (const { asset, body, sha256 } of files) {
      expect(fetch).toHaveBeenCalledWith(asset.browser_download_url, { redirect: 'follow' });
      expect(await readFile(path.join(dir, asset.name))).toEqual(body);
      table.push(`| ${asset.name} | ${body.length} | ${sha256} |`);
    }
    expect(entries.sort()).toEqual(['README.md', currentArchive, ...files.map(({ asset }) => asset.name)].sort());
    expect(readme).toBe(initialReadme.replace('tabla anterior', table.join('\n')));
  });

  it('descarta lo descargado si un digest no coincide', async () => {
    const assets = files.map(file => file.asset);
    assets[5] = { ...assets[5], digest: `sha256:${'0'.repeat(64)}` };
    mockRelease(assets);

    await expect(updatePrebuilds(root)).rejects.toThrow(`El SHA-256 de ${assets[5].name} no coincide`);
    expect((await readdir(dir)).sort()).toEqual(['README.md', currentArchive, oldArchive].sort());
    expect(await readFile(path.join(dir, 'README.md'), 'utf8')).toBe(initialReadme);
  });

  it.each(['archivo', 'digest'])('falla antes de descargar si falta un %s', async missing => {
    const assets = files.map(file => file.asset);
    const last = assets.pop()!;
    if (missing === 'digest') assets.push({ ...last, digest: '' });
    const fetch = mockRelease(assets);

    await expect(updatePrebuilds(root)).rejects.toThrow(last.name);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await readdir(dir)).sort()).toEqual(['README.md', currentArchive, oldArchive].sort());
    expect(await readFile(path.join(dir, 'README.md'), 'utf8')).toBe(initialReadme);
  });
});
