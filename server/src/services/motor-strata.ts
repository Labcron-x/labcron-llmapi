import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import os, { platform, arch } from 'node:os';
import path from 'node:path';
import { getDb, getSetting, setSetting } from '../db/index.js';
import { decrypt, encrypt } from '../lib/crypto.js';
import { endpointScopeForBaseUrl } from '../lib/endpoint-scope.js';
import { registerCustomModels } from './custom-model-register.js';
import { recordCustomModelTombstone } from './custom-model-tombstone.js';
import { alcanceMotorLocalEncendido, apagarMotorLocal, detectarHardware, puntajesModeloLocal } from './motor-local.js';

export type Paquete = 'compact' | 'balanced' | 'ultra';
export type InfoPaquete = { id: Paquete; nombre: 'Compact' | 'Balanced' | 'Ultra'; tamanoMb: number; descargaMb: number; vramIdealGb: number; recomendado: boolean; encaja: 'si' | 'justo' | 'no' };
export type EstadoStrata = {
  soportado: boolean; instalado: boolean; version: string | null;
  tarea: { tipo: 'instalar' | 'encender'; registro: string[] } | null;
  servidor: { estado: 'apagado' | 'arrancando' | 'encendido' | 'error'; puerto: number; error: string | null };
  modelo: { id: string | null; paquete: Paquete };
  paquetes: InfoPaquete[];
  ajustes: { autoArranque: boolean; puerto: number; paquete: Paquete };
  hardware: { ramGb: number; vramGb: number | null; recomendado: Paquete };
  conflictoMotorLocal: boolean;
};
const AUTO = 'strata_auto_arranque';
const PORT = 'strata_puerto';
const PACKAGE = 'strata_paquete';
const KEY = 'strata_api_key';
const PAUSED = 'strata_modelos_pausados';
const LABEL = 'Strata (local)';
const supported = () => platform() === 'win32' && arch() === 'x64';
const strataRoot = () => path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Strata', 'terminal', 'current');
const pythonExe = () => path.join(strataRoot(), 'python', 'python.exe');
const strataScript = () => path.join(strataRoot(), 'strata.py');
const installReady = () => existsSync(pythonExe()) && existsSync(strataScript());
const pythonEnv = (secret?: string): NodeJS.ProcessEnv => {
  const { PYTHONHOME: _pythonHome, PYTHONPATH: _pythonPath, ...env } = process.env;
  return { ...env, PYTHONUTF8: '1', PYTHONNOUSERSITE: '1', ...(secret ? { LABCRON_STRATA_KEY: secret } : {}) };
};
const runStrata = (args: string[], secret?: string) => spawn(pythonExe(), [strataScript(), ...args], { windowsHide: true, env: pythonEnv(secret) });
function waitForExit(proc: ChildProcess): Promise<number | null> {
  if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve(proc.exitCode);
  return new Promise(resolve => { proc.once('close', code => resolve(code)); proc.once('error', () => resolve(null)); });
}
const port = () => { const n = Number(getSetting(PORT)); return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : 3012; };
const validPackages: Paquete[] = ['compact', 'balanced', 'ultra'];
const packageOf = (value: string | undefined): Paquete => validPackages.includes(value as Paquete) ? value as Paquete : 'compact';
const paqueteInfo = [
  { id: 'compact', nombre: 'Compact', tamanoMb: 11489, vramIdealGb: 12 },
  { id: 'balanced', nombre: 'Balanced', tamanoMb: 22636, vramIdealGb: 24 },
  { id: 'ultra', nombre: 'Ultra', tamanoMb: 28078, vramIdealGb: 32 },
] as const;
export function evaluarPaquetes(ramGb: number, vramGb: number | null) {
  const recomendado: Paquete = vramGb !== null && vramGb >= 30 ? 'ultra' : vramGb !== null && vramGb >= 22 ? 'balanced' : 'compact';
  const paquetes: InfoPaquete[] = paqueteInfo.map(info => {
    const encaja = vramGb !== null && vramGb >= info.vramIdealGb ? 'si'
      : ramGb - 6 + (vramGb ?? 0) >= (info.tamanoMb + 11520) / 1024 ? 'justo' : 'no';
    return { ...info, descargaMb: info.tamanoMb + 11520 + 375, recomendado: info.id === recomendado, encaja };
  });
  return { recomendado, paquetes };
}
let task: EstadoStrata['tarea'] = null;
let state: EstadoStrata['servidor']['estado'] = 'apagado';
let error: string | null = null;
let modelId: string | null = null;
let currentPackage: Paquete | null = null;
let child: ChildProcess | undefined;
let startedByLabcron = false;
let closing = false;
const key = () => { const saved = getSetting(KEY); if (saved) { const sealed = JSON.parse(saved) as { encrypted: string; iv: string; authTag: string }; return decrypt(sealed.encrypted, sealed.iv, sealed.authTag); } const value = randomBytes(32).toString('hex'); setSetting(KEY, JSON.stringify(encrypt(value))); return value; };
const safeError = (value: unknown) => {
  let message = value instanceof Error ? value.message : String(value);
  const saved = getSetting(KEY);
  if (saved) { try { const sealed = JSON.parse(saved) as { encrypted: string; iv: string; authTag: string }; message = message.replaceAll(decrypt(sealed.encrypted, sealed.iv, sealed.authTag), '[redactado]'); } catch { /* Mantener mensaje saneado si falla el descifrado. */ } }
  return message;
};
const log = (line: string) => {
  if (!task) return;
  const saved = getSetting(KEY);
  if (saved) {
    try { const sealed = JSON.parse(saved) as { encrypted: string; iv: string; authTag: string }; line = line.replaceAll(decrypt(sealed.encrypted, sealed.iv, sealed.authTag), '[redactado]'); } catch { /* No exponer errores de descifrado en el registro de tarea. */ }
  }
  task.registro.push(line.slice(0, 1000)); task.registro = task.registro.slice(-20);
};
function pauseModels() {
  const db = getDb(); const scope = endpointScopeForBaseUrl(`http://127.0.0.1:${port()}/v1`);
  db.transaction(() => {
    const rows = db.prepare("SELECT id FROM models WHERE platform = 'custom' AND endpoint_scope = ? AND enabled = 1").all(scope) as { id: number }[];
    let paused: number[] = [];
    try { const parsed: unknown = JSON.parse(getSetting(PAUSED) ?? '[]'); if (Array.isArray(parsed)) paused = parsed.filter(Number.isSafeInteger) as number[]; } catch { /* Ajuste dañado: iniciar lista nueva. */ }
    for (const row of rows) if (!paused.includes(row.id)) paused.push(row.id);
    db.prepare("UPDATE models SET enabled = 0 WHERE platform = 'custom' AND endpoint_scope = ? AND enabled = 1").run(scope);
    setSetting(PAUSED, JSON.stringify(paused));
  })();
}
function resumeModels() {
  let paused: unknown;
  try { paused = JSON.parse(getSetting(PAUSED) ?? '[]'); } catch { paused = []; }
  if (!Array.isArray(paused) || !paused.length) return;
  const ids = paused.filter((id): id is number => Number.isSafeInteger(id));
  const db = getDb();
  db.transaction(() => {
    const update = db.prepare("UPDATE models SET enabled = 1 WHERE id = ? AND platform = 'custom' AND endpoint_scope = ?");
    const scope = endpointScopeForBaseUrl(`http://127.0.0.1:${port()}/v1`);
    for (const id of ids) update.run(id, scope);
    setSetting(PAUSED, '[]');
  })();
}
function version(): string | null {
  if (!installReady()) return null;
  try {
    const versionFile = path.join(strataRoot(), 'VERSION');
    if (existsSync(versionFile)) return readFileSync(versionFile, 'utf8').trim() || null;
    return path.basename(realpathSync(strataRoot())) || null;
  } catch { return null; }
}
export async function getEstadoStrata(): Promise<EstadoStrata> {
  const detected = await detectarHardware();
  const ramGb = Number((detected.ramTotalMb / 1024).toFixed(1));
  const nvidia = detected.gpus.filter(gpu => gpu.tipo === 'nvidia' && gpu.vramMb !== null);
  const vramGb = nvidia.length ? Number((Math.max(...nvidia.map(gpu => gpu.vramMb!)) / 1024).toFixed(1)) : null;
  const { recomendado, paquetes } = evaluarPaquetes(ramGb, vramGb);
  const elegido = packageOf(getSetting(PACKAGE) ?? recomendado);
  return { soportado: supported(), instalado: installReady(), version: version(), tarea: task && { ...task, registro: [...task.registro] }, servidor: { estado: state, puerto: port(), error }, modelo: { id: state === 'encendido' ? modelId : null, paquete: state === 'encendido' && currentPackage ? currentPackage : elegido }, paquetes, ajustes: { autoArranque: getSetting(AUTO) === '1', puerto: port(), paquete: elegido }, hardware: { ramGb, vramGb, recomendado }, conflictoMotorLocal: Boolean(alcanceMotorLocalEncendido()) };
}
export function instalarStrata(): void {
  if (task) throw new Error('Ya hay una tarea en curso.');
  if (!supported()) throw new Error('Strata solo está disponible en Windows x64.');
  task = { tipo: 'instalar', registro: [] };
  void (async () => { try {
    const folder = path.join(os.homedir(), '.labcron', 'strata'); mkdirSync(folder, { recursive: true });
    const script = path.join(folder, 'install.ps1'); const response = await fetch('https://github.com/Niko1221/Strata/releases/latest/download/install.ps1', { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error(`Descarga del instalador fallida: HTTP ${response.status}`);
    writeFileSync(script, await response.text()); log('Instalador descargado.');
    await new Promise<void>((resolve, reject) => { const proc = spawn('powershell.exe', ['-NoProfile','-ExecutionPolicy','Bypass','-File',script], { windowsHide:true, env:{...process.env, STRATA_NO_PATH:'1'} }); proc.stdout?.on('data', d => log(String(d).trim())); proc.stderr?.on('data', d => log(String(d).trim())); proc.once('error', reject); proc.once('close', code => code === 0 ? resolve() : reject(new Error(`El instalador terminó con código ${code}.`))); });
  } catch (e) { error = safeError([e instanceof Error ? e.message : String(e), task?.registro.slice(-20).join('\n')].filter(Boolean).join('\n')); state = 'error'; log(error); } finally { task = null; } })();
}
export function encenderStrata(): void {
  if (task) throw new Error('Ya hay una tarea en curso.');
  if (!supported() || !installReady()) throw new Error('Strata no está instalado o no es compatible.');
  task = { tipo: 'encender', registro: [] }; state = 'arrancando'; error = null; startedByLabcron = true;
  void (async () => { try {
    if (alcanceMotorLocalEncendido()) await apagarMotorLocal();
    if (closing) return;
    const secret = key(); const p = port(); const selected = packageOf(getSetting(PACKAGE) ?? (await getEstadoStrata()).hardware.recomendado);
    if (closing) return;
    const launch = runStrata(['launch','--family','qwen4-35b-a3b','--model',selected,'--yes','--restart','--no-tui','--access','local','--port',String(p),'--api-key-env','LABCRON_STRATA_KEY','--output','json'], secret);
    child = launch;
    child.stdout?.on('data', d => log(String(d).trim())); child.stderr?.on('data', d => log(String(d).trim()));
    let launchClosed = launch.exitCode !== null || launch.signalCode !== null;
    let launchCode = launch.exitCode;
    launch.once('close', code => { launchClosed = true; launchCode = code; });
    launch.once('error', () => { launchClosed = true; launchCode = null; });
    const launchExit = waitForExit(launch);
    const end = Date.now() + 60 * 60_000;
    let healthy = false;
    while (!closing && Date.now() < end) {
      const inicioConsulta = Date.now();
      if (launch.exitCode !== null || launch.signalCode !== null) { launchClosed = true; launchCode = launch.exitCode; }
      if (launchClosed && launchCode !== 0) throw new Error(`Strata launch terminó con código ${launchCode ?? 'desconocido'}.`);
      const health = await fetch(`http://127.0.0.1:${p}/health`, { signal: AbortSignal.timeout(5000) }).catch(() => null);
      if (launch.exitCode !== null || launch.signalCode !== null) { launchClosed = true; launchCode = launch.exitCode; }
      if (launchClosed && launchCode !== 0) throw new Error(`Strata launch terminó con código ${launchCode ?? 'desconocido'}.`);
      if (health?.status === 200) { healthy = true; break; }
      const pause = new Promise<void>(resolve => setTimeout(resolve, Math.max(0, 5000 - (Date.now() - inicioConsulta))));
      if (launchClosed) await pause;
      else await Promise.race([pause, launchExit.then(() => {})]);
    }
    if (closing) return;
    if (!healthy) throw new Error('Strata no cargó el modelo dentro del plazo de 60 minutos.');
    const response = await fetch(`http://127.0.0.1:${p}/v1/models`, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(5000) }); if (!response.ok) throw new Error('Strata no devolvió los modelos.');
    const data = await response.json() as { data?: { id: string }[] }; modelId = data.data?.[0]?.id ?? null; if (!modelId) throw new Error('Strata no publicó un modelo.');
    const db = getDb(); const base = `http://127.0.0.1:${p}/v1`; const scope = endpointScopeForBaseUrl(base);
    const anteriores = db.prepare("SELECT id, model_id FROM models WHERE platform = 'custom' AND endpoint_scope = ?").all(scope) as { id: number; model_id: string }[];
    const registered = registerCustomModels(db, base, secret, LABEL, undefined, [{ modelId, displayName: modelId }]).registered;
    const puntajes = puntajesModeloLocal(modelId);
    if (puntajes) for (const item of registered) if (item.created) db.prepare('UPDATE models SET size_label = ?, intelligence_rank = ?, speed_rank = ? WHERE id = ?').run(puntajes.sizeLabel, puntajes.intelligenceRank, puntajes.speedRank, item.modelDbId);
    const borrarFallback = db.prepare('DELETE FROM fallback_config WHERE model_db_id = ?'); const borrarPerfil = db.prepare('DELETE FROM profile_models WHERE model_db_id = ?'); const borrar = db.prepare('DELETE FROM models WHERE id = ?');
    for (const prev of anteriores) if (prev.model_id !== modelId) { recordCustomModelTombstone(db, scope, prev.model_id); borrarFallback.run(prev.id); borrarPerfil.run(prev.id); borrar.run(prev.id); }
    resumeModels(); currentPackage = selected; state = 'encendido';
  } catch (e) { error = safeError([e instanceof Error ? e.message : String(e), task?.registro.slice(-20).join('\n')].filter(Boolean).join('\n')); state = 'error'; log(error); } finally { task = null; } })();
}
export async function apagarStrata(): Promise<void> {
  if (state === 'apagado') return;
  closing = true;
  try {
    if (child && child.exitCode === null && child.signalCode === null) { child.kill(); await waitForExit(child); }
    const stop = runStrata(['launch', '--stop'], key());
    stop.once('error', () => {});
    await waitForExit(stop);
    pauseModels(); state = 'apagado'; modelId = null; currentPackage = null; error = null;
  } finally { child = undefined; closing = false; }
}
export async function actualizarAjustesStrata(c: { autoArranque?: boolean; puerto?: number; paquete?: Paquete }): Promise<EstadoStrata> {
  const running = state === 'arrancando' || state === 'encendido';
  const selected = packageOf(getSetting(PACKAGE) ?? (await getEstadoStrata()).hardware.recomendado);
  if (running && ((c.puerto !== undefined && c.puerto !== port()) || (c.paquete !== undefined && c.paquete !== selected))) throw new Error('Apaga Strata para cambiar de paquete o de puerto.');
  if (c.autoArranque !== undefined) setSetting(AUTO, c.autoArranque ? '1' : '0');
  if (c.puerto !== undefined) setSetting(PORT, String(c.puerto));
  if (c.paquete !== undefined) setSetting(PACKAGE, c.paquete);
  return getEstadoStrata();
}
export async function arrancarStrata(): Promise<void> { if (getSetting(AUTO) === '1' && installReady()) encenderStrata(); }
export function cerrarStrata(): void { closing = true; if (!startedByLabcron) return; const proc = runStrata(['launch', '--stop'], key()); proc.unref(); }
