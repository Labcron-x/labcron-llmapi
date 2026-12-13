// Comprobaciones de instalación del lanzador /inicio. estadoInstalacion solo lee el sistema de archivos y la
// base: no ejecuta procesos ni devuelve contenido de archivos, claves o tokens.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { parseEnv } from 'node:util';
import { getDb, getUnifiedApiKey } from '../db/index.js';
import { getAllProviders } from '../providers/index.js';

export type ItemInstalacion = { id: string; ok: boolean; detalle?: string };
export type EstadoInstalacion = { items: ItemInstalacion[]; instalador: boolean };

const configPath = (home: string) => path.join(home, '.config', 'orquestar-agentes', 'config');
const codexHome = (home: string) => process.env.CODEX_HOME || path.join(home, '.codex');
const skillCodex = (home: string) => path.join(codexHome(home), 'skills', 'orquestar-codex', 'SKILL.md');
const skillOrquestador = (home: string) => path.join(home, '.claude', 'skills', 'orquestar-agentes');
export const rutaInstalador = (home = os.homedir()) =>
  path.join(skillOrquestador(home), 'instalar.ps1');
export const rutaLanzador = (home: string) => path.join(skillOrquestador(home), 'scripts', 'lanzador.ps1');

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
export function buscarGitBash(home: string): string | undefined {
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

export function loginClaude(home: string): boolean {
  if (esArchivo(path.join(home, '.claude', '.credentials.json'))) return true;
  try {
    const json = JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8'));
    return !!json && typeof json === 'object' && json.oauthAccount !== undefined;
  } catch { return false; }
}

export function loginCodex(home: string): boolean {
  return esArchivo(path.join(codexHome(home), 'auth.json'));
}

function claveLabcronConfigurada(home: string): boolean {
  let guardada: string | undefined;
  try {
    guardada = parseEnv(fs.readFileSync(configPath(home), 'utf8').replace(/^\uFEFF/, '')).LABCRON_KEY;
  } catch { return false; }
  if (!guardada?.trim()) return false;
  try { return guardada === getUnifiedApiKey(); } catch { return true; }
}

export function guardarClaveLabcron(home: string): number {
  const clave = getUnifiedApiKey();
  const archivos = [configPath(home)];
  // Guarda la copia opcional primero para que se pueda reintentar si falla.
  if (esArchivo(skillCodex(home))) archivos.unshift(path.join(home, '.config', 'orquestar-codex', 'config'));
  for (const archivo of archivos) {
    let config = '';
    try { config = fs.readFileSync(archivo, 'latin1'); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const bom = config.startsWith('\xef\xbb\xbf') ? config.slice(0, 3) : '';
    config = config.slice(bom.length);
    const linea = `LABCRON_KEY="${clave}"`;
    const asignacion = /^([ \t]*(?:export[ \t]+)?)LABCRON_KEY[ \t]*=[^\r\n]*/gm;
    const salto = config.match(/\r?\n/)?.[0] ?? '\n';
    const actualizada = asignacion.test(config)
      ? config.replace(asignacion, (_, prefijo: string) => prefijo + linea)
      : config + (config && !config.endsWith('\n') ? salto : '') + linea + salto;
    fs.mkdirSync(path.dirname(archivo), { recursive: true, mode: 0o700 });
    const temporal = `${archivo}.${randomUUID()}.tmp`;
    const fd = fs.openSync(temporal, 'wx', 0o600);
    try {
      try {
        if (process.platform !== 'win32') fs.fchmodSync(fd, 0o600);
        fs.writeFileSync(fd, bom + actualizada, 'latin1');
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(temporal, archivo);
    } catch (error) {
      fs.rmSync(temporal, { force: true });
      throw error;
    }
  }
  return archivos.length;
}

function tieneAccesoDirecto(home: string): boolean {
  const { APPDATA, OneDrive } = process.env;
  const carpetas = [path.join(home, 'Desktop')];
  if (APPDATA) carpetas.push(path.join(APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
  if (OneDrive) carpetas.push(path.join(OneDrive, 'Desktop'), path.join(OneDrive, 'Escritorio'));
  return carpetas.some(carpeta => esArchivo(path.join(carpeta, 'Labcron.lnk')));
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
    { id: 'skill-orquestador', ok: esArchivo(path.join(skillOrquestador(home), 'SKILL.md')) },
    { id: 'skill-codex', ok: esArchivo(skillCodex(home)) },
    { id: 'login-claude', ok: loginClaude(home) },
    { id: 'login-codex', ok: esArchivo(path.join(codexHome(home), 'auth.json')) },
    { id: 'clave-labcron', ok: claveLabcronConfigurada(home) },
    { id: 'keys-proveedores', ok: keys > 0, detalle: String(keys) },
    { id: 'carpeta-proyectos', ok: esDirectorio(path.join(home, 'proyectos')) },
  ];
  if (process.platform === 'win32') items.push({ id: 'acceso-directo', ok: tieneAccesoDirecto(home) });
  return { items, instalador: process.platform === 'win32' && esArchivo(rutaInstalador(home)) };
}

const rutaPowerShell = () => path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

function ejecutarPowerShell(powershell: string, comando: string, env: Record<string, string>, error: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', comando], {
      env: { ...process.env, ...env },
      stdio: 'ignore',
      windowsHide: true,
    });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(error)));
  });
}

// Abre una ventana visible de PowerShell con el instalador. El comando es constante: la ruta viaja como valor
// de entorno, igual que launchAgent del escritorio, nunca dentro del texto que PowerShell interpreta.
// `actualizar` agrega el parámetro fijo -Actualizar (solo actualiza lo que ya está instalado).
export function abrirInstalador(ruta: string, { actualizar = false } = {}): Promise<void> {
  const powershell = rutaPowerShell();
  const comando = "$ErrorActionPreference = 'Stop'; Start-Process -FilePath $env:LABCRON_PS "
    + "-ArgumentList (@('-NoProfile','-ExecutionPolicy','Bypass','-File',('\"' + $env:LABCRON_INSTALADOR + '\"'))"
    + (actualizar ? " + @('-Actualizar')" : '') + ') -WindowStyle Normal';
  return ejecutarPowerShell(powershell, comando, { LABCRON_PS: powershell, LABCRON_INSTALADOR: ruta },
    'No se pudo abrir el instalador.');
}

export function crearAccesoDirecto(home: string, lanzador: string): Promise<void> {
  const powershell = rutaPowerShell();
  const comando = `
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
foreach ($ubicacion in @('Desktop', 'Programs')) {
  $carpeta = [Environment]::GetFolderPath($ubicacion)
  [void][IO.Directory]::CreateDirectory($carpeta)
  $acceso = $shell.CreateShortcut((Join-Path -Path $carpeta -ChildPath 'Labcron.lnk'))
  $acceso.TargetPath = $env:LABCRON_PS
  $acceso.Arguments = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File ' + [char]34 + $env:LABCRON_LANZADOR + [char]34
  $acceso.WorkingDirectory = $env:LABCRON_HOME
  if (Test-Path -LiteralPath $env:LABCRON_ICONO -PathType Leaf) { $acceso.IconLocation = $env:LABCRON_ICONO + ',0' }
  $acceso.Description = 'Labcron: abre Claude, Codex y el router Labcron LLM'
  $acceso.Save()
}`;
  return ejecutarPowerShell(powershell, comando, {
    LABCRON_PS: powershell,
    LABCRON_LANZADOR: lanzador,
    LABCRON_HOME: home,
    LABCRON_ICONO: path.join(skillOrquestador(home), 'assets', 'labcron.ico'),
  }, 'No se pudo crear el ícono Labcron.');
}
