import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const PLATFORMS = ['win32-x64', 'win32-arm64', 'darwin-arm64', 'darwin-x64', 'linux-x64', 'linux-arm64'];
const TABLE_START = '<!-- prebuilds:inicio -->';
const TABLE_END = '<!-- prebuilds:fin -->';

export function isObsoletePrebuild(name, version) {
  if (!name.startsWith('better-sqlite3-') || !name.endsWith('.tar.gz')) return false;
  const archiveVersion = /^better-sqlite3-v(.+)-(?:node|electron|node-webkit|napi)-v\d+-/.exec(name)?.[1];
  return archiveVersion !== version;
}

async function fetchChecked(url, options, context) {
  let response;
  try {
    response = await fetch(url, options);
  } catch (error) {
    throw new Error(`${context}: ${error.message}`, { cause: error });
  }
  if (!response.ok) throw new Error(`${context}: HTTP ${response.status}`);
  return response;
}

export async function updatePrebuilds(repoRoot) {
  const lock = JSON.parse(await readFile(path.join(repoRoot, 'package-lock.json'), 'utf8'));
  const version = lock.packages?.['node_modules/better-sqlite3']?.version;
  if (!version) throw new Error('Falta la versión de better-sqlite3 en package-lock.json.');

  const token = process.env.GITHUB_TOKEN;
  const response = await fetchChecked(
    `https://api.github.com/repos/WiseLibs/better-sqlite3/releases/tags/v${version}`,
    { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    `No se pudo consultar el release v${version} en GitHub`,
  );
  const release = await response.json();
  const assets = PLATFORMS.map(platform => {
    const name = `better-sqlite3-v${version}-node-v127-${platform}.tar.gz`;
    const asset = release.assets?.find(item => item.name === name);
    if (!asset) throw new Error(`Falta el archivo ${name} en el release.`);
    if (!/^sha256:[a-f0-9]{64}$/i.test(asset.digest)) {
      throw new Error(`Falta un digest SHA-256 válido para ${name}.`);
    }
    if (!asset.browser_download_url) throw new Error(`Falta la URL de descarga para ${name}.`);
    return { name, digest: asset.digest.toLowerCase(), url: asset.browser_download_url };
  });

  const vendorDir = path.join(repoRoot, 'vendor', 'prebuilds');
  const readmePath = path.join(vendorDir, 'README.md');
  const readme = await readFile(readmePath, 'utf8');
  const start = readme.indexOf(TABLE_START);
  const end = readme.indexOf(TABLE_END);
  if (start < 0 || end < start + TABLE_START.length) {
    throw new Error('Faltan las marcas de la tabla de prebuilds en el README o están fuera de orden.');
  }

  const staging = await mkdtemp(path.join(vendorDir, '.prebuilds-'));
  try {
    const rows = ['| Archivo | Tamaño (bytes) | SHA-256 |', '| --- | ---: | --- |'];
    for (const { name, digest, url } of assets) {
      const archive = path.join(staging, name);
      const download = await fetchChecked(url, { redirect: 'follow' }, `No se pudo descargar ${name}`);
      if (!download.body) throw new Error(`La descarga de ${name} no tiene contenido.`);
      await pipeline(download.body, createWriteStream(archive));
      const bytes = await readFile(archive);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      if (`sha256:${sha256}` !== digest) throw new Error(`El SHA-256 de ${name} no coincide con el digest del release.`);
      rows.push(`| ${name} | ${bytes.length} | ${sha256} |`);
    }

    const newline = readme.includes('\r\n') ? '\r\n' : '\n';
    const table = ['', ...rows, ''].join(newline);
    const stagedReadme = path.join(staging, 'README.md');
    await writeFile(stagedReadme, readme.slice(0, start + TABLE_START.length) + table + readme.slice(end));

    for (const { name } of assets) await rename(path.join(staging, name), path.join(vendorDir, name));
    await rename(stagedReadme, readmePath);
    for (const name of await readdir(vendorDir)) {
      if (isObsoletePrebuild(name, version)) await rm(path.join(vendorDir, name), { force: true });
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return version;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const version = await updatePrebuilds(fileURLToPath(new URL('..', import.meta.url)));
    console.log(`Binarios de better-sqlite3 v${version} actualizados en vendor/prebuilds/.`);
  } catch (error) {
    console.error(`No se pudieron actualizar los binarios de better-sqlite3: ${error.message}`);
    process.exitCode = 1;
  }
}
