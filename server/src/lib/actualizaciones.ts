// Revisa si hay versiones nuevas de las skills (git) y de los CLI (npm) para el lanzador /inicio. git corre con
// execFile, sin shell y con argumentos fijos; la versión instalada de cada CLI sale de su package.json (o de
// `<cli>.exe --version` para el instalador nativo de Claude) y la nueva, del registro de npm.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { buscarEjecutable, esArchivo, rutaInstalador } from './instalacion.js';

export type ItemActualizacion = { id: string; actual: string | null; nueva: string | null; hay: boolean; detalle?: string };
export type EstadoActualizaciones = { items: ItemActualizacion[]; aplicar: boolean };

const TOPE_MS = 15_000;
const GUARDADO_MS = 6 * 60 * 60 * 1000;
const CLIS = [
  { id: 'codex', comando: 'codex', paquete: '@openai/codex' },
  { id: 'claude', comando: 'claude', paquete: '@anthropic-ai/claude-code' },
  { id: 'opencode', comando: 'opencode', paquete: 'opencode-ai' },
  { id: 'gemini', comando: 'gemini', paquete: '@google/gemini-cli' },
] as const;

let guardado: { en: number; valor: EstadoActualizaciones } | undefined;

function correr(archivo: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(archivo, args, { timeout: TOPE_MS, windowsHide: true }, (err, stdout) => {
      if (err) reject(err);
      else resolve(String(stdout).trim());
    });
  });
}

/** > 0 si `a` es más nueva que `b`. Compara solo los números de la parte principal (1.2.3). */
export function compararVersiones(a: string, b: string): number {
  const partes = (v: string) => v.split('-')[0].split('.').map(n => Number.parseInt(n, 10) || 0);
  const [x, y] = [partes(a), partes(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diferencia = (x[i] ?? 0) - (y[i] ?? 0);
    if (diferencia) return diferencia;
  }
  return 0;
}

async function revisarRepo(id: string, dir: string, soloMain: boolean): Promise<ItemActualizacion | undefined> {
  if (!fs.existsSync(dir)) return undefined;
  const item = (actual: string | null, detalle: string): ItemActualizacion => ({ id, actual, nueva: null, hay: false, detalle });
  if (!fs.existsSync(path.join(dir, '.git'))) return item(null, 'no es un repo git');
  let actual: string | null = null;
  try {
    actual = await correr('git', ['-C', dir, 'rev-parse', '--short', 'HEAD']);
    const rama = await correr('git', ['-C', dir, 'rev-parse', '--abbrev-ref', 'HEAD']);
    if (soloMain && rama !== 'main') return item(actual, `está en la rama ${rama}`);
    if (await correr('git', ['-C', dir, 'status', '--porcelain'])) return item(actual, 'tiene cambios locales');
    await correr('git', ['-C', dir, 'fetch', '-q']);
    const nueva = await correr('git', ['-C', dir, 'rev-parse', '--short', '@{u}']);
    const atraso = Number(await correr('git', ['-C', dir, 'rev-list', '--count', 'HEAD..@{u}']));
    return { id, actual, nueva, hay: atraso > 0 };
  } catch {
    return item(actual, 'sin rama remota o sin conexión');
  }
}

// Busca el package.json del paquete: junto al atajo de npm en Windows (<prefijo>/node_modules/<paquete>) o
// subiendo desde el archivo real al que apunta el enlace en macOS y Linux.
function versionInstalada(ejecutable: string, paquete: string): string | null {
  const candidatos = [path.join(path.dirname(ejecutable), 'node_modules', paquete, 'package.json')];
  try {
    let dir = path.dirname(fs.realpathSync(ejecutable));
    for (let i = 0; i < 6; i++) {
      candidatos.push(path.join(dir, 'package.json'), path.join(dir, 'node_modules', paquete, 'package.json'));
      dir = path.dirname(dir);
    }
  } catch { /* Sin enlace que seguir. */ }
  for (const archivo of candidatos) {
    try {
      const json = JSON.parse(fs.readFileSync(archivo, 'utf8'));
      if (json?.name === paquete && typeof json.version === 'string') return json.version;
    } catch { /* Siguiente candidato. */ }
  }
  return null;
}

async function versionPorComando(ejecutable: string): Promise<string | null> {
  // Los .cmd de npm no se pueden correr sin shell; solo se consulta un ejecutable real (claude.exe nativo).
  if (/\.(cmd|bat)$/i.test(ejecutable)) return null;
  try {
    return (await correr(ejecutable, ['--version'])).match(/\d+\.\d+\.\d+/)?.[0] ?? null;
  } catch { return null; }
}

async function ultimaVersion(paquete: string): Promise<string> {
  const res = await fetch(`https://registry.npmjs.org/${paquete.replace('/', '%2F')}/latest`, {
    headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TOPE_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { version } = await res.json() as { version?: unknown };
  if (typeof version !== 'string') throw new Error('Sin versión');
  return version;
}

async function revisarCli(cli: typeof CLIS[number], home: string): Promise<ItemActualizacion | undefined> {
  const ejecutable = buscarEjecutable(cli.comando, home);
  if (!ejecutable) return undefined;
  const actual = versionInstalada(ejecutable, cli.paquete) ?? await versionPorComando(ejecutable);
  try {
    const nueva = await ultimaVersion(cli.paquete);
    return { id: cli.id, actual, nueva, hay: actual !== null && compararVersiones(nueva, actual) > 0 };
  } catch {
    return { id: cli.id, actual, nueva: null, hay: false, detalle: 'no pude consultar la versión nueva' };
  }
}

export async function estadoActualizaciones(home = os.homedir(), forzar = false): Promise<EstadoActualizaciones> {
  if (!forzar && guardado && Date.now() - guardado.en < GUARDADO_MS) return guardado.valor;
  const codexHome = process.env.CODEX_HOME || path.join(home, '.codex');
  const items = await Promise.all([
    revisarRepo('skill-orquestador', path.join(home, '.claude', 'skills', 'orquestar-agentes'), true),
    revisarRepo('skill-codex', path.join(codexHome, 'skills', 'orquestar-codex'), false),
    ...CLIS.map(cli => revisarCli(cli, home)),
  ]);
  const valor = {
    items: items.filter((item): item is ItemActualizacion => item !== undefined),
    aplicar: process.platform === 'win32' && esArchivo(rutaInstalador(home)),
  };
  guardado = { en: Date.now(), valor };
  return valor;
}

export function olvidarActualizaciones(): void {
  guardado = undefined;
}
