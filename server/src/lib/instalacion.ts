// Comprobaciones de instalación del lanzador /inicio. estadoInstalacion solo lee el sistema de archivos y la
// base: no ejecuta procesos ni devuelve contenido de archivos, claves o tokens.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseEnv } from 'node:util';
import { getDb } from '../db/index.js';
import { getAllProviders } from '../providers/index.js';

export type ItemInstalacion = { id: string; ok: boolean; detalle?: string };
export type EstadoInstalacion = { items: ItemInstalacion[]; instalador: boolean };

const configPath = (home: string) => path.join(home, '.config', 'orquestar-agentes', 'config');
const codexHome = (home: string) => process.env.CODEX_HOME || path.join(home, '.codex');
export const rutaInstalador = (home = os.homedir()) =>
  path.join(home, '.claude', 'skills', 'orquestar-agentes', 'instalar.ps1');

export function esArchivo(file: string): boolean {
  try { return fs.statSync(file).isFile(); } catch { return false; }
}

function esDirectorio(dir: string): boolean {
  try { return fs.statSync(dir).isDirectory(); } catch { return false; }
}

function ejecutable(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch { return false; }
}

// Mismos directorios habituales que findAgentExecutable del escritorio, copiados aquí para no importar de
// desktop/.
function directorios(home: string): string[] {
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(dir => path.isAbsolute(dir));
  if (process.platform === 'win32') {
    if (process.env.APPDATA) dirs.push(path.join(process.env.APPDATA, 'npm'));
    dirs.push(path.join(home, '.local', 'bin'), path.join(home, 'scoop', 'shims'));
  } else {
    dirs.push(path.join(home, '.local/bin'), path.join(home, '.npm-global/bin'), '/opt/homebrew/bin', '/usr/local/bin');
    const versions = path.join(home, '.nvm/versions/node');
    if (fs.existsSync(versions)) {
      for (const version of fs.readdirSync(versions).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))) {
        dirs.push(path.join(versions, version, 'bin'));
      }
    }
  }
  return dirs;
}

export function buscarEjecutable(nombre: string, home: string): string | undefined {
  const windows = process.platform === 'win32';
  for (const dir of directorios(home)) {
    for (const ext of windows ? ['.exe', '.cmd', '.bat'] : ['']) {
      const file = path.join(dir, nombre + ext);
      if (ejecutable(file)) return file;
    }
  }
  return undefined;
}

// Git Bash es el bin\bash.exe de Git for Windows. Nunca System32\bash.exe, que es WSL.
function buscarGitBash(home: string): string | undefined {
  if (process.platform !== 'win32') return buscarEjecutable('bash', home);
  const candidatos: string[] = [];
  const git = buscarEjecutable('git', home);
  if (git) {
    const raiz = path.dirname(path.dirname(git));
    candidatos.push(path.join(raiz, 'bin', 'bash.exe'), path.join(raiz, 'usr', 'bin', 'bash.exe'));
  }
  for (const dir of directorios(home)) {
    if (/system32/i.test(dir)) continue;
    candidatos.push(path.join(dir, 'bash.exe'));
  }
  candidatos.push('C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe');
  for (const candidato of candidatos) {
    if (/system32/i.test(candidato)) continue;
    if (ejecutable(candidato)) return candidato;
  }
  return undefined;
}

function loginClaude(home: string): boolean {
  if (esArchivo(path.join(home, '.claude', '.credentials.json'))) return true;
  try {
    const json = JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8'));
    return !!json && typeof json === 'object' && json.oauthAccount !== undefined;
  } catch { return false; }
}

function claveLabcronConfigurada(home: string): boolean {
  try {
    return !!parseEnv(fs.readFileSync(configPath(home), 'utf8')).LABCRON_KEY?.trim();
  } catch { return false; }
}

// Keys activas de proveedores que piden key (los gratis sin key, como Kilo, no cuentan).
function contarKeysProveedores(): number {
  try {
    const sinKey = new Set<string>(getAllProviders().filter(p => p.keyless).map(p => p.platform));
    const filas = getDb().prepare('SELECT platform FROM api_keys WHERE enabled = 1').all() as { platform: string }[];
    return filas.filter(fila => !sinKey.has(fila.platform)).length;
  } catch { return 0; }
}

export function estadoInstalacion(home = os.homedir()): EstadoInstalacion {
  const exe = (id: string, file: string | undefined): ItemInstalacion =>
    file ? { id, ok: true, detalle: file } : { id, ok: false };
  const keys = contarKeysProveedores();
  const items: ItemInstalacion[] = [
    exe('git', buscarEjecutable('git', home)),
    exe('git-bash', buscarGitBash(home)),
    exe('node', buscarEjecutable('node', home)),
    exe('claude', buscarEjecutable('claude', home)),
    exe('codex', buscarEjecutable('codex', home)),
    exe('opencode', buscarEjecutable('opencode', home)),
    exe('gemini', buscarEjecutable('gemini', home)),
    { id: 'skill-orquestador', ok: esArchivo(path.join(home, '.claude', 'skills', 'orquestar-agentes', 'SKILL.md')) },
    { id: 'skill-codex', ok: esArchivo(path.join(codexHome(home), 'skills', 'orquestar-codex', 'SKILL.md')) },
    { id: 'login-claude', ok: loginClaude(home) },
    { id: 'login-codex', ok: esArchivo(path.join(codexHome(home), 'auth.json')) },
    { id: 'clave-labcron', ok: claveLabcronConfigurada(home) },
    { id: 'keys-proveedores', ok: keys > 0, detalle: String(keys) },
    { id: 'carpeta-proyectos', ok: esDirectorio(path.join(home, 'proyectos')) },
  ];
  return { items, instalador: process.platform === 'win32' && esArchivo(rutaInstalador(home)) };
}

// Abre una ventana visible de PowerShell con el instalador. El comando es constante: la ruta viaja como valor
// de entorno, igual que launchAgent del escritorio, nunca dentro del texto que PowerShell interpreta.
// `actualizar` agrega el parámetro fijo -Actualizar (solo actualiza lo que ya está instalado).
export function abrirInstalador(ruta: string, { actualizar = false } = {}): Promise<void> {
  const powershell = path.join(process.env.SystemRoot ?? 'C:\\Windows','System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const comando = "$ErrorActionPreference = 'Stop'; Start-Process -FilePath $env:LABCRON_PS "
    + "-ArgumentList (@('-NoProfile','-ExecutionPolicy','Bypass','-File',('\"' + $env:LABCRON_INSTALADOR + '\"'))"
    + (actualizar ? " + @('-Actualizar')" : '') + ') -WindowStyle Normal';
  return new Promise((resolve, reject) => {
    const child = spawn(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', comando], {
      env: { ...process.env, LABCRON_PS: powershell, LABCRON_INSTALADOR: ruta },
      stdio: 'ignore',
      windowsHide: true,
    });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error('No se pudo abrir el instalador.')));
  });
}
