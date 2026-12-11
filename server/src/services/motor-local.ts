import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync, statfsSync, writeFileSync, chmodSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as esperar } from 'node:timers/promises';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { getDb, getSetting, setSetting } from '../db/index.js';
import { decrypt, encrypt } from '../lib/crypto.js';
import { endpointScopeForBaseUrl } from '../lib/endpoint-scope.js';
import { guardarPrioridad, leerModelos as leerModelosOrquestador, leerPrioridad } from '../lib/orquestador-prioridad.js';
import { registerCustomModels } from './custom-model-register.js';
import { recordCustomModelTombstone } from './custom-model-tombstone.js';

const ejecutar = promisify(execFile);
const VERSION = 'b13023';
const ETIQUETA = 'Labcron local (llama.cpp)';
const MB = 1024 * 1024;
const VERSION_AJUSTE = 'motor_local_version';
const BACKEND_AJUSTE = 'motor_local_backend';
const AUTO_AJUSTE = 'motor_local_auto';
const CARPETA_AJUSTE = 'motor_local_carpeta';
const CONTEXTO_AJUSTE = 'motor_local_contexto';
const PAUSADOS_AJUSTE = 'motor_local_pausados';
const EN_ROUTER_AJUSTE = 'local_en_router';
const MODELO_AJUSTE = 'motor_local_modelo';
const RAZONAMIENTO_AJUSTE = 'motor_local_razonamiento';
export const nivelesRazonamientoLocal = ['low', 'medium', 'high'] as const;
type RazonamientoLocal = typeof nivelesRazonamientoLocal[number];
const presupuestoRazonamiento: Record<RazonamientoLocal, number> = { low: 1024, medium: 4096, high: -1 };
const ORQUESTADOR_LOCAL_PREVIO = 'orquestador_local_previo';
const RELEASE = 'https://api.github.com/repos/ggml-org/llama.cpp/releases/tags/' + VERSION;
const ORIGEN_ASSETS = 'https://github.com/ggml-org/llama.cpp/releases/download/' + VERSION + '/';
const archivosPorPlataforma: Record<string, Record<string, string>> = {
  'win32-x64': { cpu: 'win-cpu-x64.zip', vulkan: 'win-vulkan-x64.zip', 'cuda-12.4': 'win-cuda-12.4-x64.zip', 'cuda-13.5': 'win-cuda-13.5-x64.zip' },
  'win32-arm64': { cpu: 'win-cpu-arm64.zip' },
  'darwin-arm64': { metal: 'macos-arm64.tar.gz' },
  'darwin-x64': { cpu: 'macos-x64.tar.gz' },
  'linux-x64': { cpu: 'ubuntu-x64.tar.gz', vulkan: 'ubuntu-vulkan-x64.tar.gz' },
  'linux-arm64': { cpu: 'ubuntu-arm64.tar.gz' },
};

type Gpu = { nombre: string; vramMb: number | null; tipo: 'nvidia' | 'amd' | 'intel' | 'apple' | 'otra'; driver?: string };
type Hardware = { ramTotalMb: number; ramLibreMb: number; cpuNucleos: number; gpus: Gpu[] };
type EstadoServidor = 'apagado' | 'arrancando' | 'encendido' | 'error';
type EstadoModelo = 'no' | 'descargando' | 'incompleto' | 'descargado' | 'cargado' | 'error';
type Modelo = { id: string; estado: EstadoModelo; progreso: number | null; vision: boolean; error: string | null };
type ProgresoArchivos = Record<string, { done: number; total: number }>;
type ModeloMotor = {
  id: string;
  status?: { value: string; progress?: ProgresoArchivos };
  architecture?: { input_modalities?: string[] };
  input_modalities?: string[];
};
type Descarga = { progreso: number | null };
type Sesion = {
  proceso: ChildProcess;
  puerto: number;
  key: string;
  cierre: AbortController;
  temporal: boolean;
  deteniendo?: boolean;
  stderr: string;
  descargas: Map<string, Descarga>;
  seguimiento?: AbortController;
  sincronizacion: Promise<void>;
};
type Tarea = {
  tipo: 'instalar-motor';
  fase: 'descargando' | 'verificando' | 'extrayendo';
  progreso: number;
  error: string | null;
};
type Ajustes = { autoArranque: boolean; contexto: number; enRouter: boolean; modelo: string | null; razonamiento: RazonamientoLocal };
type Asset = { name: string; browser_download_url: string; digest: string; size: number };
type EntradaCatalogo = { id: string; nombre: string; ramMinMb: number; moe?: boolean; version?: string };

const raiz = () => path.join(os.homedir(), '.labcron', 'motor-local');
export const plataforma = () => `${os.platform()}-${os.arch()}`;
const esWindows = () => os.platform() === 'win32';
const mensaje = (error: unknown) => error instanceof Error ? error.message : String(error);
const baseMotor = (puerto: number) => `http://127.0.0.1:${puerto}`;
let tarea: Tarea | null = null;
let sesion: Sesion | undefined;
let estado: EstadoServidor = 'apagado';
let errorServidor: string | null = null;
const erroresDescargas = new Map<string, string>();
let cerrando = false;
let ciclo = Promise.resolve();
let gpusEnCache: Promise<Gpu[]> | undefined;
let gpusVencen = 0;

export class MotorSinInstalarError extends Error {
  constructor() {
    super('Primero instala el motor.');
  }
}

function puertoLocal(): number {
  const puerto = Number(process.env.LABCRON_MOTOR_LOCAL_PUERTO);
  return Number.isInteger(puerto) && puerto > 0 && puerto <= 65535 ? puerto : 3011;
}

function tipoGpu(nombre: string): Gpu['tipo'] {
  if (/nvidia/i.test(nombre)) return 'nvidia';
  if (/amd|radeon/i.test(nombre)) return 'amd';
  if (/intel/i.test(nombre)) return 'intel';
  if (/apple/i.test(nombre)) return 'apple';
  return 'otra';
}

export async function detectarHardware(): Promise<Hardware> {
  const ramTotalMb = Math.floor(os.totalmem() / MB);
  const ramLibreMb = Math.floor(os.freemem() / MB);
  const cpuNucleos = os.cpus().length;
  if (!gpusEnCache || Date.now() >= gpusVencen) {
    gpusVencen = Infinity;
    gpusEnCache = detectarGpus(ramTotalMb).finally(() => {
      gpusVencen = Date.now() + 10 * 60_000;
    });
  }
  return { ramTotalMb, ramLibreMb, cpuNucleos, gpus: await gpusEnCache };
}

async function detectarGpus(ramTotalMb: number): Promise<Gpu[]> {
  const gpus: Gpu[] = [];
  if (plataforma() === 'darwin-arm64') {
    return [{ nombre: 'Apple GPU', vramMb: ramTotalMb, tipo: 'apple' }];
  }
  try {
    const { stdout } = await ejecutar('nvidia-smi', [
      '--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits',
    ], { timeout: 5000, windowsHide: true });
    for (const linea of stdout.trim().split(/\r?\n/)) {
      const [nombre, memoria, driver] = linea.split(',').map(valor => valor.trim());
      if (!nombre || !driver) continue;
      gpus.push({ nombre, tipo: 'nvidia', vramMb: Number(memoria) > 0 ? Number(memoria) : null, driver });
    }
  } catch { /* El controlador NVIDIA puede no estar instalado. */ }
  if (esWindows() && !gpus.length) {
    try {
      const { stdout } = await ejecutar('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        'Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM,DriverVersion | ConvertTo-Json -Compress',
      ], { timeout: 5000, windowsHide: true });
      type Controlador = { Name?: string; AdapterRAM?: number; DriverVersion?: string };
      const datos = JSON.parse(stdout) as Controlador | Controlador[] | null;
      for (const gpu of [datos].flat()) {
        if (!gpu?.Name) continue;
        const bytes = Number(gpu.AdapterRAM);
        gpus.push({
          nombre: gpu.Name, tipo: tipoGpu(gpu.Name),
          vramMb: bytes > 0 && bytes < 0xffffffff ? Math.floor(bytes / MB) : null,
          driver: gpu.DriverVersion,
        });
      }
    } catch { /* En equipos sin información de GPU queda la lista vacía. */ }
  }
  return gpus;
}

export function backendSugerido(sistema: string, gpus: Gpu[]): string {
  if (sistema === 'darwin-arm64') return 'metal';
  const nvidia = gpus.filter(gpu => gpu.tipo === 'nvidia');
  if (sistema === 'win32-x64') {
    if (nvidia.some(gpu => Number.parseFloat(gpu.driver ?? '') >= 580)) return 'cuda-13.5';
    if (nvidia.some(gpu => Number.parseFloat(gpu.driver ?? '') >= 550)) return 'cuda-12.4';
    if (gpus.length > 0) return 'vulkan';
  }
  if (sistema === 'linux-x64' && nvidia.length > 0) return 'vulkan';
  return 'cpu';
}

export function nombresAssets(sistema: string, backend: string): string[] {
  const archivo = Object.hasOwn(archivosPorPlataforma[sistema] ?? {}, backend) && archivosPorPlataforma[sistema][backend];
  if (!archivo) return [];
  const nombres = [`llama-${VERSION}-bin-${archivo}`];
  if (sistema === 'win32-x64' && backend.startsWith('cuda-')) nombres.push(`cudart-llama-bin-${archivo}`);
  return nombres;
}

function buscarBinario(carpeta: string): string | undefined {
  const nombre = esWindows() ? 'llama-server.exe' : 'llama-server';
  try {
    for (const archivo of readdirSync(carpeta, { recursive: true, withFileTypes: true })) {
      if (archivo.isFile() && archivo.name === nombre) return path.join(archivo.parentPath, archivo.name);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

function motorInstalado() {
  const version = getSetting(VERSION_AJUSTE);
  const backend = getSetting(BACKEND_AJUSTE);
  if (!version || !/^b\d+$/.test(version) || !backend || !nombresAssets(plataforma(), backend).length) return null;
  const carpeta = path.join(raiz(), `${version}-${backend}`);
  return { version, backend, carpeta, binario: buscarBinario(carpeta) };
}

export function idLlamaCpp(id: string): string {
  return id.replace(/:UD-/i, ':');
}

export function getAjustesLocal(): Ajustes {
  const contexto = Number(getSetting(CONTEXTO_AJUSTE));
  const razonamiento = getSetting(RAZONAMIENTO_AJUSTE);
  const guardado = getSetting(MODELO_AJUSTE) || '';
  const modelo = idLlamaCpp(guardado);
  if (modelo !== guardado) {
    try {
      mkdirSync(raiz(), { recursive: true });
      writeFileSync(path.join(raiz(), 'modelo-elegido'), `${modelo}\n`);
      setSetting(MODELO_AJUSTE, modelo);
    } catch {
      // Si falla la persistencia, el valor guardado permite reintentar la migración.
    }
  }
  return {
    autoArranque: getSetting(AUTO_AJUSTE) === '1',
    contexto: Number.isInteger(contexto) && contexto >= 2048 && contexto <= 131072 ? contexto : 8192,
    enRouter: getSetting(EN_ROUTER_AJUSTE) === '1',
    modelo: modelo || null,
    razonamiento: nivelesRazonamientoLocal.find(nivel => nivel === razonamiento) ?? 'low',
  };
}

// Carpeta de los modelos (LLAMA_CACHE de llama-server, una para todos). Por defecto dentro de la carpeta del motor; el
// usuario puede elegir otro disco (sin espacio o más rápido). Lo ya bajado en la carpeta anterior se queda allí.
const carpetaModelosPorDefecto = () => path.join(raiz(), 'modelos');
export function carpetaModelosLocal(): string {
  return getSetting(CARPETA_AJUSTE) || carpetaModelosPorDefecto();
}
function libresGbEn(dir: string): number {
  try {
    const s = statfsSync(path.parse(path.resolve(dir)).root);
    return Math.round((s.bavail * s.bsize) / 1e8) / 10;
  } catch { return 0; }
}
let cacheUnidades: { en: number; raices: string[] } | null = null;
function unidades(): string[] {
  if (!esWindows()) return [];
  if (cacheUnidades && Date.now() - cacheUnidades.en < 30_000) return cacheUnidades.raices;
  const raices: string[] = [];
  for (let letra = 67; letra <= 90; letra++) {
    const unidad = `${String.fromCharCode(letra)}:\\`;
    if (!existsSync(unidad)) continue;
    try { const s = statfsSync(unidad); if (s.blocks * s.bsize >= 1e9) raices.push(unidad); } catch { /* unidad sin disco */ }
  }
  cacheUnidades = { en: Date.now(), raices };
  return raices;
}
export function almacenamientoLocal() {
  const carpeta = carpetaModelosLocal();
  const porDefecto = carpetaModelosPorDefecto();
  const raizDefecto = path.parse(path.resolve(porDefecto)).root.toLowerCase();
  const opciones = unidades().map(unidad => {
    const opcion = unidad.toLowerCase() === raizDefecto ? porDefecto : path.join(unidad, 'Labcron-modelos');
    return { carpeta: opcion, libresGb: libresGbEn(opcion) };
  });
  if (!opciones.some(o => o.carpeta.toLowerCase() === carpeta.toLowerCase())) opciones.push({ carpeta, libresGb: libresGbEn(carpeta) });
  return { carpeta, porDefecto, automatica: !getSetting(CARPETA_AJUSTE), libresGb: libresGbEn(carpeta), opciones };
}

export function getServidorLocal() {
  return { estado: sesion?.temporal ? 'apagado' : estado, puerto: sesion?.puerto ?? puertoLocal(), error: errorServidor };
}

export function alcanceMotorLocalEncendido(): string | null {
  return estado === 'encendido' && sesion && !sesion.temporal && !sesion.cierre.signal.aborted
    ? endpointScopeForBaseUrl(baseMotor(sesion.puerto) + '/v1')
    : null;
}

function sincronizarPrioridadLocal(accion: 'activar' | 'actualizar' | 'restaurar') {
  try {
    const copia = getSetting(ORQUESTADOR_LOCAL_PREVIO);
    if (copia === undefined && accion !== 'activar') return;
    const home = os.homedir();
    const agentes = leerPrioridad(home);
    const local = agentes.find(a => a.id === 'local')!;
    const previo: unknown = copia === undefined
      ? { activo: local.activo, modelo: leerModelosOrquestador(home).local }
      : JSON.parse(copia);
    const modeloValido = (valor: unknown): valor is string | null =>
      valor === null || (typeof valor === 'string' && /^[\w.:/@-]+$/.test(valor));
    if (!esObjeto(previo) || typeof previo.activo !== 'boolean' || !modeloValido(previo.modelo)) {
      throw new Error('La prioridad local anterior es inválida.');
    }
    const elegido = accion === 'restaurar' ? null : getAjustesLocal().modelo;
    const modelo = accion === 'restaurar' ? previo.modelo : elegido ? `llamacpp/${elegido}` : 'local/auto';
    if (!modeloValido(modelo)) throw new Error('El modelo local elegido es inválido.');
    if (copia === undefined) setSetting(ORQUESTADOR_LOCAL_PREVIO, JSON.stringify(previo));
    const activo = accion === 'restaurar' ? previo.activo : accion === 'activar' || local.activo;
    guardarPrioridad(home, agentes.map(a => a === local ? { id: a.id, activo, modelo } : a));
    if (accion === 'restaurar') getDb().prepare('DELETE FROM settings WHERE key = ?').run(ORQUESTADOR_LOCAL_PREVIO);
  } catch (error) {
    console.warn('No se pudo sincronizar la prioridad del modelo local:', mensaje(error));
  }
}

function registrarError(error: unknown, actual?: Sesion, detalle = '', fatal = true) {
  if (fatal && (!sesion || estado === 'arrancando')) {
    estado = 'error';
    sincronizarPrioridadLocal('restaurar');
    pausarModelos(actual?.puerto ?? puertoLocal());
  }
  const texto = [mensaje(error), detalle].filter(Boolean).join('\n');
  errorServidor = actual ? texto.replaceAll(actual.key, '[redactado]') : texto;
}

export async function getEstadoLocal(puedeGestionar: boolean) {
  const hardware = await detectarHardware();
  const sistema = plataforma();
  const sugerido = backendSugerido(sistema, hardware.gpus);
  const motor = motorInstalado();
  const db = getDb();
  const baseUrl = baseMotor(sesion?.puerto ?? puertoLocal()) + '/v1';
  const registrado = db.prepare("SELECT 1 FROM api_keys WHERE platform = 'custom' AND base_url = ? AND label = ?").get(baseUrl, ETIQUETA);
  const cantidad = db.prepare("SELECT count(*) AS cantidad FROM models WHERE platform = 'custom' AND endpoint_scope = ?")
    .get(endpointScopeForBaseUrl(baseUrl)) as { cantidad: number };
  return {
    plataforma: sistema, hardware,
    motor: {
      instalado: Boolean(motor?.binario),
      configurado: apiKeyLocalValida(),
      version: motor?.binario ? motor.version : null,
      backend: motor?.binario ? motor.backend : null,
      backendSugerido: sugerido,
      backends: Object.keys(archivosPorPlataforma[sistema] ?? {}),
    },
    servidor: getServidorLocal(), ajustes: getAjustesLocal(), almacenamiento: almacenamientoLocal(),
    proveedor: { registrado: Boolean(registrado), modelos: registrado ? cantidad.cantidad : 0 },
    tarea, puedeGestionar,
  };
}

// A restart, an explicit start/stop and the final swap of an installation
// share the same process. Keep those changes ordered even across HTTP awaits.
function enCiclo<T>(operacion: () => Promise<T>): Promise<T> {
  const resultado = ciclo.then(operacion);
  ciclo = resultado.then(() => undefined, () => undefined);
  return resultado;
}

async function descargarAsset(asset: Asset, carpeta: string, actual: Tarea, previo: number, total: number) {
  const archivo = path.join(carpeta, asset.name);
  const respuesta = await fetch(asset.browser_download_url, { signal: AbortSignal.timeout(30 * 60_000) });
  if (!respuesta.ok || !respuesta.body) throw new Error(`No se pudo descargar ${asset.name} (HTTP ${respuesta.status}).`);
  let bytes = previo;
  const progreso = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length;
      actual.progreso = total > 0 ? Math.min(100, Math.floor(bytes * 100 / total)) : 0;
      callback(null, chunk);
    },
  });
  await pipeline(respuesta.body, progreso, createWriteStream(archivo, { flags: 'wx' }));
  return archivo;
}

async function instalar(backend: string, nombres: string[], actual: Tarea) {
  let temporal: string | undefined;
  let fallo: string | null = null;
  try {
    const respuesta = await fetch(RELEASE, { signal: AbortSignal.timeout(15_000) });
    if (!respuesta.ok) throw new Error(`No se pudo consultar la release ${VERSION} (HTTP ${respuesta.status}).`);
    const { assets } = await respuesta.json() as { assets: Asset[] };
    const seleccionados = nombres.map(nombre => {
      const asset = assets.find(entrada => entrada.name === nombre);
      if (!asset) throw new Error(`La release ${VERSION} no contiene ${nombre}.`);
      if (asset.browser_download_url !== ORIGEN_ASSETS + nombre || !/^sha256:[0-9a-f]{64}$/i.test(asset.digest)) {
        throw new Error(`URL o SHA-256 inválido para ${nombre}.`);
      }
      return asset;
    });

    await mkdir(raiz(), { recursive: true, mode: 0o700 });
    const etapa = temporal = await mkdtemp(path.join(raiz(), 'instalacion-'));
    const total = seleccionados.reduce((suma, asset) => suma + asset.size, 0);
    const archivos = [];
    let previo = 0;
    for (const asset of seleccionados) {
      archivos.push(await descargarAsset(asset, etapa, actual, previo, total));
      previo += asset.size;
    }
    actual.fase = 'verificando';
    actual.progreso = 0;
    for (const [indice, archivo] of archivos.entries()) {
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(archivo)) hash.update(chunk);
      if ('sha256:' + hash.digest('hex') !== seleccionados[indice].digest.toLowerCase()) {
        throw new Error(`El SHA-256 no coincide para ${seleccionados[indice].name}.`);
      }
      actual.progreso = Math.floor((indice + 1) * 100 / archivos.length);
    }

    actual.fase = 'extrayendo';
    actual.progreso = 0;
    const extraido = path.join(etapa, 'motor');
    const runtime = path.join(etapa, 'runtime');
    for (const [indice, archivo] of archivos.entries()) {
      const destino = indice === 0 ? extraido : runtime;
      await mkdir(destino, { mode: 0o700 });
      // Windows ships bsdtar, which reads both ZIP and tar.gz. GNU tar from
      // Git for Windows can be first on PATH and does not read ZIP.
      const tar = esWindows() ? path.win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
      await ejecutar(tar, ['-xf', archivo, '-C', destino], { windowsHide: true, timeout: 120_000 });
      actual.progreso = Math.floor((indice + 1) * 100 / archivos.length);
    }
    const binario = buscarBinario(extraido);
    if (!binario) throw new Error('El archivo extraído no contiene llama-server.');
    if (archivos.length > 1) {
      const dlls = readdirSync(runtime, { recursive: true, withFileTypes: true })
        .filter(archivo => archivo.isFile() && /\.dll$/i.test(archivo.name));
      if (!dlls.length) throw new Error('El runtime CUDA no contiene las DLL necesarias.');
      for (const dll of dlls) await cp(path.join(dll.parentPath, dll.name), path.join(path.dirname(binario), dll.name));
    }

    await enCiclo(async () => {
      if (cerrando) throw new Error('Labcron se está cerrando.');
      const anterior = motorInstalado();
      const destino = path.join(raiz(), `${VERSION}-${backend}`);
      const respaldo = path.join(etapa, 'anterior');
      const reiniciar = sesion && !sesion.temporal;
      if (sesion) await apagar();
      let respaldado = false;
      let movido = false;
      try {
        try {
          await rename(destino, respaldo);
          respaldado = true;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        await rename(extraido, destino);
        movido = true;
        getDb().transaction(() => {
          setSetting(VERSION_AJUSTE, VERSION);
          setSetting(BACKEND_AJUSTE, backend);
        })();
      } catch (error) {
        if (movido) await rename(destino, extraido);
        if (respaldado) await rename(respaldo, destino);
        if (reiniciar) await encender();
        throw error;
      }
      try {
        if (anterior && anterior.carpeta !== destino) await rm(anterior.carpeta, { recursive: true, force: true });
      } finally {
        if (reiniciar) await encender();
      }
      if (reiniciar && estado === 'error') throw new Error(errorServidor ?? 'No se pudo reiniciar el motor.');
    });
  } catch (error) {
    fallo = mensaje(error);
  } finally {
    try {
      if (temporal) await rm(temporal, { recursive: true, force: true });
    } catch (error) {
      fallo ??= mensaje(error);
    }
    actual.error = fallo;
    if (!fallo) tarea = null;
  }
}

export async function instalarMotorLocal(solicitado?: string) {
  const sistema = plataforma();
  if (tarea && !tarea.error) return { status: 409, error: 'Ya hay una instalación en curso.' } as const;
  const backend = solicitado ?? backendSugerido(sistema, (await detectarHardware()).gpus);
  const nombres = nombresAssets(sistema, backend);
  if (nombres.length === 0) return { status: 400, error: 'Backend inválido para este sistema.' } as const;
  if (tarea && !tarea.error) return { status: 409, error: 'Ya hay una instalación en curso.' } as const;
  const actual: Tarea = { tipo: 'instalar-motor', fase: 'descargando', progreso: 0, error: null };
  tarea = actual;
  void instalar(backend, nombres, actual);
  return { status: 202, tarea: { ...actual } } as const;
}

function keyLocal(archivo: string): string {
  try {
    writeFileSync(archivo, 'labcron-local-' + randomBytes(32).toString('base64url') + '\n', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  if (!esWindows()) chmodSync(archivo, 0o600);
  const key = readFileSync(archivo, 'utf8').trim();
  if (!/^labcron-local-[A-Za-z0-9_-]{43}$/.test(key)) throw new Error('El archivo api-key del motor local es inválido.');
  return key;
}

// El api-key del motor local existe y tiene el formato correcto.
export function apiKeyLocalValida(): boolean {
  const archivo = path.join(raiz(), 'api-key');
  try {
    if (!existsSync(archivo)) return false;
    const key = readFileSync(archivo, 'utf8').trim();
    return /^labcron-local-[A-Za-z0-9_-]{43}$/.test(key);
  } catch { return false; }
}

async function comprobarPuerto(puerto: number) {
  await new Promise<void>((resolve, reject) => {
    const prueba = createServer();
    prueba.once('error', error => reject(
      (error as NodeJS.ErrnoException).code === 'EADDRINUSE' ? new Error(`El puerto ${puerto} está ocupado.`) : error,
    ));
    prueba.listen(puerto, '127.0.0.1', () => prueba.close(error => error ? reject(error) : resolve()));
  });
}

function opcionesTaskkill(pid: number) {
  return ['/PID', String(pid), '/T', '/F'];
}

function matarGrupo(pid: number) {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
}

function modelosPausados(): Set<number> {
  const ajuste = getSetting(PAUSADOS_AJUSTE);
  try {
    const ids: unknown = JSON.parse(ajuste ?? '[]');
    if (Array.isArray(ids)) return new Set(ids.filter(id => Number.isSafeInteger(id)));
  } catch { /* El ajuste puede estar dañado. */ }
  return new Set();
}

function pausarModelos(puerto: number) {
  const db = getDb();
  const alcance = endpointScopeForBaseUrl(baseMotor(puerto) + '/v1');
  db.transaction(() => {
    const activos = db.prepare("SELECT id FROM models WHERE platform = 'custom' AND endpoint_scope = ? AND enabled = 1")
      .all(alcance) as { id: number }[];
    if (!activos.length) return;
    const pausados = modelosPausados();
    for (const { id } of activos) pausados.add(id);
    db.prepare("UPDATE models SET enabled = 0 WHERE platform = 'custom' AND endpoint_scope = ? AND enabled = 1").run(alcance);
    setSetting(PAUSADOS_AJUSTE, JSON.stringify([...pausados]));
  })();
}

async function apagar() {
  const actual = sesion;
  if (actual) {
    const { proceso } = actual;
    const pid = proceso.pid;
    if (pid) {
      actual.deteniendo = true;
      try {
        if (esWindows()) {
          await ejecutar('taskkill', opcionesTaskkill(pid), { timeout: 5000, windowsHide: true });
        } else {
          matarGrupo(pid);
        }
      } catch (error) {
        if (proceso.exitCode === null && proceso.signalCode === null) throw error;
      } finally {
        actual.deteniendo = false;
      }
    }
    actual.cierre.abort();
    if (pid && proceso.exitCode === null && proceso.signalCode === null) {
      await new Promise<void>(resolve => proceso.once('exit', () => resolve()));
    }
    if (sesion === actual) sesion = undefined;
  }
  estado = 'apagado';
  errorServidor = null;
  sincronizarPrioridadLocal('restaurar');
  pausarModelos(actual?.puerto ?? puertoLocal());
}

export function cerrarMotorLocal() {
  if (cerrando && !sesion) return;
  cerrando = true;
  sincronizarPrioridadLocal('restaurar');
  const actual = sesion;
  if (!actual) return;
  actual.cierre.abort();
  const pid = actual.proceso.pid;
  if (!pid) return;
  try {
    if (esWindows()) execFileSync('taskkill', opcionesTaskkill(pid), { timeout: 5000, windowsHide: true, stdio: 'ignore' });
    else matarGrupo(pid);
  } catch (error) {
    // The exit handler can retry an unsuccessful signal-time cleanup.
    registrarError(error, actual);
    return;
  }
  sesion = undefined;
  estado = 'apagado';
  errorServidor = null;
  try {
    pausarModelos(actual.puerto);
  } catch (error) {
    // El evento exit puede reintentar el cierre con la base de datos ya cerrada.
    console.warn('No se pudieron pausar los modelos locales durante el cierre:', mensaje(error));
  }
}

async function fetchMotor(actual: Sesion, ruta: string, init: RequestInit = {}, timeout = 15_000) {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${actual.key}`);
  const signal = AbortSignal.any([actual.cierre.signal, init.signal ?? AbortSignal.timeout(timeout)]);
  const respuesta = await fetch(baseMotor(actual.puerto) + ruta, { ...init, headers, signal, redirect: 'error' });
  if (!respuesta.ok) {
    const datos = await respuesta.json().catch(() => null) as { error?: { message?: unknown } } | null;
    const motivo = datos?.error?.message;
    throw new Error(typeof motivo === 'string' && motivo
      ? motivo.replaceAll(actual.key, '[redactado]') : `llama.cpp respondió HTTP ${respuesta.status} en ${ruta}.`);
  }
  return respuesta;
}

async function leerModelos(actual: Sesion, ruta = '/models'): Promise<ModeloMotor[]> {
  const respuesta = await fetchMotor(actual, ruta);
  const datos = await respuesta.json() as { data?: ModeloMotor[] };
  if (!Array.isArray(datos.data) || datos.data.some(modelo => typeof modelo?.id !== 'string' || !modelo.id)) {
    throw new Error('llama.cpp devolvió una lista de modelos inválida.');
  }
  return datos.data;
}

const tieneVision = (modelo: ModeloMotor) => (modelo.architecture?.input_modalities ?? modelo.input_modalities)?.includes('image') === true;

export function puntajesModeloLocal(id: string) {
  const nombre = id.slice(id.lastIndexOf('/') + 1).split(':', 1)[0];
  const parametros = [...nombre.matchAll(/(\d+(?:\.\d+)?)B/gi)].map(coincidencia => Number(coincidencia[1]));
  if (!parametros.length) return;
  const total = Math.max(...parametros);
  const activos = nombre.match(/-A(\d+(?:\.\d+)?)B/i);
  const activosB = activos ? Number(activos[1]) : total;
  const sizeLabel = total < 15 ? 'Small' : total < 100 ? 'Medium' : 'Large';
  const intelligenceRank = [[2, 110], [6, 100], [15, 92], [40, 89], [100, 83]]
    .find(([limite]) => total < limite)?.[1] ?? 75;
  const speedRank = [[2, 3], [6, 6], [15, 10]].find(([limite]) => activosB < limite)?.[1] ?? 15;
  return { sizeLabel, intelligenceRank, speedRank };
}

function sincronizarProveedor(actual: Sesion) {
  const sincronizacion = actual.sincronizacion.then(async () => {
    const modelos = (await leerModelos(actual, '/v1/models'))
      .filter(modelo => modelo.status?.value !== 'incomplete' && modelo.status?.value !== 'downloading');
    if (actual.cierre.signal.aborted || estado === 'error') return;
    const baseUrl = baseMotor(actual.puerto) + '/v1';
    const alcance = endpointScopeForBaseUrl(baseUrl);
    const db = getDb();
    db.transaction(() => {
      // Restore a regenerated machine key on our credential instead of
      // adding an invalid alternative to the endpoint's credential pool.
      const existente = db.prepare("SELECT id, encrypted_key, iv, auth_tag FROM api_keys WHERE platform = 'custom' AND base_url = ? AND label = ? ORDER BY id LIMIT 1")
        .get(baseUrl, ETIQUETA) as { id: number; encrypted_key: string; iv: string; auth_tag: string } | undefined;
      let anterior: string | undefined;
      if (existente) {
        try { anterior = decrypt(existente.encrypted_key, existente.iv, existente.auth_tag); } catch { /* Se restaura con la key local. */ }
      }
      if (existente && anterior !== actual.key) {
        const { encrypted, iv, authTag } = encrypt(actual.key);
        db.prepare('UPDATE api_keys SET encrypted_key = ?, iv = ?, auth_tag = ? WHERE id = ?')
          .run(encrypted, iv, authTag, existente.id);
      }
      const pausados = modelosPausados();
      const desactivados = db.prepare("SELECT id FROM models WHERE platform = 'custom' AND endpoint_scope = ? AND enabled = 0")
        .all(alcance) as { id: number }[];
      const { registered } = registerCustomModels(db, baseUrl, actual.key, ETIQUETA, undefined, modelos.map(modelo => ({
        modelId: modelo.id, displayName: null, supportsVision: tieneVision(modelo),
      })));
      const actualizarPuntajes = db.prepare('UPDATE models SET size_label = ?, intelligence_rank = ?, speed_rank = ? WHERE id = ?');
      for (const modelo of registered) {
        if (!modelo.created) continue;
        const puntajes = puntajesModeloLocal(modelo.model);
        if (puntajes) actualizarPuntajes.run(puntajes.sizeLabel, puntajes.intelligenceRank, puntajes.speedRank, modelo.modelDbId);
      }
      // El registro compartido activa los modelos existentes. Conserva las desactivaciones manuales.
      const desactivar = db.prepare('UPDATE models SET enabled = 0 WHERE id = ?');
      for (const { id } of desactivados) {
        if (!pausados.has(id)) desactivar.run(id);
      }
      if (pausados.size) setSetting(PAUSADOS_AJUSTE, '[]');
      db.prepare("UPDATE models SET context_window = ? WHERE platform = 'custom' AND endpoint_scope = ?")
        .run(getAjustesLocal().contexto, alcance);
      const presentes = new Set(modelos.map(modelo => modelo.id));
      const registrados = db.prepare("SELECT id, model_id FROM models WHERE platform = 'custom' AND endpoint_scope = ?")
        .all(alcance) as { id: number; model_id: string }[];
      const borrarFallback = db.prepare('DELETE FROM fallback_config WHERE model_db_id = ?');
      const borrarPerfil = db.prepare('DELETE FROM profile_models WHERE model_db_id = ?');
      const borrar = db.prepare('DELETE FROM models WHERE id = ?');
      for (const modelo of registrados) {
        if (presentes.has(modelo.model_id)) continue;
        recordCustomModelTombstone(db, alcance, modelo.model_id);
        borrarFallback.run(modelo.id);
        borrarPerfil.run(modelo.id);
        borrar.run(modelo.id);
      }
    })();
    // «Usar en el Labcron LLM Router» apagado: los modelos quedan pausados aunque el motor esté encendido.
    if (actual.temporal || !getAjustesLocal().enRouter) pausarModelos(actual.puerto);
  });
  actual.sincronizacion = sincronizacion.catch(() => {});
  return sincronizacion;
}

async function encender(temporal = false, omitirPreset?: string) {
  if (cerrando) return;
  if (sesion) {
    if (!temporal && sesion.temporal) {
      sesion.temporal = false;
      if (alcanceMotorLocalEncendido()) sincronizarPrioridadLocal('activar');
      if (getAjustesLocal().enRouter) {
        try { await sincronizarProveedor(sesion); } catch (error) { registrarError(error, sesion); }
      }
    }
    return;
  }
  const puerto = puertoLocal();
  let actual: Sesion | undefined;
  try {
    const binario = motorInstalado()?.binario;
    if (!binario) throw new MotorSinInstalarError();
    estado = 'arrancando';
    errorServidor = null;
    await comprobarPuerto(puerto);
    const cache = carpetaModelosLocal();
    await mkdir(cache, { recursive: true, mode: 0o700 });
    const presets = await generarPresets(undefined, omitirPreset);
    if (cerrando) return;
    const archivo = path.join(raiz(), 'api-key');
    const key = keyLocal(archivo);
    const proceso = spawn(binario, [
      '--host', '127.0.0.1', '--port', String(puerto), '--api-key-file', archivo,
      '--models-max', '1', '--ctx-size', String(getAjustesLocal().contexto), '--no-webui',
      '--models-preset', presets,
    ], {
      cwd: path.dirname(binario), env: { ...process.env, LLAMA_CACHE: cache },
      windowsHide: true, detached: !esWindows(), stdio: ['ignore', 'ignore', 'pipe'],
    });
    const iniciada: Sesion = {
      proceso, puerto, key, cierre: new AbortController(), temporal, stderr: '',
      descargas: new Map(), sincronizacion: Promise.resolve(),
    };
    actual = sesion = iniciada;
    proceso.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
      iniciada.stderr = (iniciada.stderr + chunk).slice(-8192);
    });
    const fallo = (error: Error) => {
      if (sesion !== iniciada || iniciada.deteniendo || iniciada.cierre.signal.aborted) return;
      iniciada.cierre.abort();
      sesion = undefined;
      const salida = iniciada.stderr.trim().split(/\r?\n/).slice(-8).join('\n');
      registrarError(/address already in use|10048/i.test(salida) ? new Error(`El puerto ${puerto} está ocupado.`) : error, iniciada, salida);
      for (const id of iniciada.descargas.keys()) erroresDescargas.set(id, errorServidor ?? mensaje(error));
    };
    proceso.once('error', fallo);
    proceso.once('exit', () => {
      if (!esWindows() && proceso.pid && !iniciada.cierre.signal.aborted) matarGrupo(proceso.pid);
    });
    proceso.once('close', (codigo, senal) => fallo(new Error(`llama-server terminó (${codigo ?? senal}).`)));

    const limite = AbortSignal.any([iniciada.cierre.signal, AbortSignal.timeout(30_000)]);
    while (!limite.aborted) {
      try {
        const salud = await fetch(baseMotor(puerto) + '/health', {
          signal: AbortSignal.any([limite, AbortSignal.timeout(1000)]), redirect: 'error',
        });
        await salud.body?.cancel();
        if (salud.status === 200) break;
      } catch { /* El proceso aún puede estar inicializándose. */ }
      await esperar(250, undefined, { signal: limite });
    }
    if (limite.aborted) throw new Error('llama-server no respondió a /health en 30 segundos.');
    await sincronizarProveedor(iniciada);
    if (sesion === iniciada && !iniciada.cierre.signal.aborted) {
      estado = 'encendido';
      if (!iniciada.temporal) sincronizarPrioridadLocal('activar');
    }
  } catch (error) {
    if (cerrando || (actual && sesion !== actual)) return;
    if (error instanceof MotorSinInstalarError) {
      pausarModelos(puerto);
      throw error;
    }
    const salida = actual?.stderr.trim().split(/\r?\n/).slice(-8).join('\n');
    const motivo = (error as Error).name === 'AbortError'
      ? new Error('llama-server no respondió a /health en 30 segundos.')
      : error;
    try {
      await apagar();
      registrarError(motivo, actual, salida);
    } catch (errorApagado) {
      registrarError(`${mensaje(motivo)} ${mensaje(errorApagado)}`, actual, salida);
    }
  }
}

export function encenderMotorLocal() {
  return enCiclo(() => encender());
}

export function apagarMotorLocal() {
  return enCiclo(async () => {
    try {
      await apagar();
      erroresDescargas.clear();
    } catch (error) { registrarError(error, sesion); }
  });
}

// Se comprueba dentro de enCiclo: «Encender» puede haber tomado la misma sesión.
async function apagarTemporal(actual: Sesion) {
  if (sesion !== actual || !actual.temporal || actual.descargas.size) return;
  try { await apagar(); } catch (error) { registrarError(error, actual); }
}

export function arrancarMotorLocal() {
  if (process.env.NODE_ENV === 'test') return;
  if (!alcanceMotorLocalEncendido()) sincronizarPrioridadLocal('restaurar');
  if (!sesion) pausarModelos(puertoLocal());
  if (!process.listeners('exit').includes(cerrarMotorLocal)) process.once('exit', cerrarMotorLocal);
  setImmediate(() => {
    void enCiclo(async () => {
      if (getAjustesLocal().autoArranque && motorInstalado()?.binario) await encender();
    }).catch(error => registrarError(error));
  });
}

export function actualizarAjustesLocal(cambios: Partial<Ajustes> & { carpeta?: string | null }) {
  return enCiclo(async () => {
    const anterior = getAjustesLocal();
    const carpetaAnterior = carpetaModelosLocal();
    const modelo = idLlamaCpp(cambios.modelo ?? '');
    getDb().transaction(() => {
      if (cambios.autoArranque !== undefined) setSetting(AUTO_AJUSTE, cambios.autoArranque ? '1' : '0');
      if (cambios.contexto !== undefined) setSetting(CONTEXTO_AJUSTE, String(cambios.contexto));
      if (cambios.enRouter !== undefined) setSetting(EN_ROUTER_AJUSTE, cambios.enRouter ? '1' : '0');
      if (cambios.carpeta !== undefined) setSetting(CARPETA_AJUSTE, cambios.carpeta === null ? '' : path.normalize(cambios.carpeta));
      if (cambios.modelo !== undefined) setSetting(MODELO_AJUSTE, modelo);
      if (cambios.razonamiento !== undefined) setSetting(RAZONAMIENTO_AJUSTE, cambios.razonamiento);
    })();
    if (cambios.modelo !== undefined && modelo !== (anterior.modelo ?? '') && alcanceMotorLocalEncendido()) {
      sincronizarPrioridadLocal('actualizar');
    }
    if (modelo) {
      await mkdir(raiz(), { recursive: true });
      await writeFile(path.join(raiz(), 'modelo-elegido'), `${modelo}\n`);
    }
    const otraCarpeta = cambios.carpeta !== undefined && carpetaModelosLocal() !== carpetaAnterior;
    if (otraCarpeta) erroresDescargas.clear();
    if (sesion && !sesion.temporal && cambios.enRouter !== undefined && cambios.enRouter !== anterior.enRouter) {
      // Encendido: el router empieza o deja de usar los modelos al momento (reanudar = la misma sincronización que al arrancar).
      if (cambios.enRouter) {
        try { await sincronizarProveedor(sesion); } catch (error) { registrarError(error, sesion); }
      } else {
        pausarModelos(sesion.puerto);
      }
    }
    // Contexto y carpeta los toma llama-server al arrancar: si está encendido, se reinicia.
    if (sesion && ((cambios.contexto !== undefined && cambios.contexto !== anterior.contexto) || otraCarpeta)) {
      const reiniciar = !sesion.temporal;
      try {
        await apagar();
        if (reiniciar) await encender();
      } catch (error) {
        registrarError(error, sesion);
      }
    } else if (sesion && cambios.razonamiento !== undefined) {
      await actualizarInventario(sesion);
    }
    return getAjustesLocal();
  });
}

function progresoModelo(archivos?: ProgresoArchivos) {
  let hechos = 0;
  let total = 0;
  for (const archivo of Object.values(archivos ?? {})) {
    if (archivo?.total > 0 && Number.isFinite(archivo.done)) {
      hechos += archivo.done;
      total += archivo.total;
    }
  }
  return total > 0 ? Math.max(0, Math.min(100, Math.floor(100 * hechos / total))) : null;
}

function estadoModelo(valor?: string): EstadoModelo {
  switch (valor) {
    case 'loaded': return 'cargado';
    case 'downloading': return 'descargando';
    case 'incomplete': return 'incompleto';
    default: return 'descargado';
  }
}

const shardGguf = /-(\d+)-of-(\d+)\.gguf$/i;

export function quantGguf(nombre: string): string | undefined {
  if (!/\.gguf$/i.test(nombre) || /^(?:mmproj|mtp|dflash|eagle3|dspark)[-_.]/i.test(nombre)) return;
  const sinShard = nombre.replace(shardGguf, '').replace(/\.gguf$/i, '');
  return /(?:^|[-.])((?:IQ|Q|TQ|MXFP|NVFP)\d[\w]*|BF16|F16|F32)$/i.exec(sinShard)?.[1]?.toUpperCase();
}

function leerCarpetaCache(carpeta: string, recursive = false) {
  try {
    return readdirSync(carpeta, { withFileTypes: true, recursive });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return [];
  }
}

function modelosEnDisco(): Map<string, Modelo> {
  const cache = carpetaModelosLocal();
  const incompletos = new Set<string>();
  try {
    const datos = JSON.parse(readFileSync(path.join(cache, 'unfinished-downloads.json'), 'utf8')) as {
      downloads?: { model?: string }[];
    } | null;
    if (Array.isArray(datos?.downloads)) {
      for (const descarga of datos.downloads) {
        if (typeof descarga?.model === 'string') incompletos.add(idLlamaCpp(descarga.model).toLowerCase());
      }
    }
  } catch (error) {
    if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  const modelos = new Map<string, Modelo>();
  for (const carpeta of leerCarpetaCache(cache)) {
    const repo = /^models--([\w.-]+?)--([\w.-]+)$/.exec(carpeta.name);
    if (!carpeta.isDirectory() || !repo) continue;
    const nombreRepo = `${repo[1]}/${repo[2]}`;
    const snapshots = path.join(cache, carpeta.name, 'snapshots');
    for (const snapshot of leerCarpetaCache(snapshots)) {
      if (!snapshot.isDirectory()) continue;
      const archivos = leerCarpetaCache(path.join(snapshots, snapshot.name), true).filter(archivo =>
        /\.gguf$/i.test(archivo.name) && (archivo.isFile() || (archivo.isSymbolicLink() &&
          statSync(path.join(archivo.parentPath, archivo.name), { throwIfNoEntry: false })?.isFile())));
      const rutas = new Set(archivos.map(archivo => path.join(archivo.parentPath, archivo.name).toLowerCase()));
      const vision = archivos.some(archivo => /^mmproj-/i.test(archivo.name));
      for (const archivo of archivos) {
        const quant = quantGguf(archivo.name);
        if (!quant) continue;
        const id = `${nombreRepo}:${quant}`;
        if (incompletos.has(id.toLowerCase()) || incompletos.has(nombreRepo.toLowerCase())) continue;
        const shard = shardGguf.exec(archivo.name);
        if (shard) {
          const total = Number(shard[2]);
          if (Number(shard[1]) !== 1 || total < 1 || total > rutas.size) continue;
          let completo = true;
          for (let parte = 2; parte <= total && completo; parte++) {
            const siguiente = archivo.name.replace(shardGguf, `-${String(parte).padStart(shard[1].length, '0')}-of-${shard[2]}.gguf`);
            completo = rutas.has(path.join(archivo.parentPath, siguiente).toLowerCase());
          }
          if (!completo) continue;
        }
        modelos.set(id, { id, estado: 'descargado', progreso: null, vision: vision || modelos.get(id)?.vision === true, error: null });
      }
    }
  }
  return modelos;
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

async function leerPresets(): Promise<Map<string, string[]>> {
  const rutaPresets = (directorio: string) => fileURLToPath(new URL(`../${directorio}presets-llamacpp.json`, import.meta.url));
  for (const archivo of [rutaPresets('data/'), rutaPresets('../src/data/')]) {
    try {
      // La referencia de tipo incluye el JSON en la salida de tsc.
      const datos: Partial<Record<keyof typeof import('../data/presets-llamacpp.json'), unknown>> | null =
        JSON.parse(await readFile(archivo, 'utf8'));
      if (datos?.version !== 1 || !esObjeto(datos.presets)) throw new Error('El archivo de presets de llama.cpp es inválido.');

      const presets = new Map<string, string[]>();
      for (const [repo, opciones] of Object.entries(datos.presets)) {
        if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !esObjeto(opciones)) throw new Error('Repositorio u opciones inválidos en los presets de llama.cpp.');
        const lineas = Object.entries(opciones).map(([clave, valor]) => {
          if (!/^[a-z][a-z0-9-]*$/.test(clave) ||
            !(typeof valor === 'string' || Number.isFinite(valor) || typeof valor === 'boolean') ||
            /[\r\n\u0085\u2028\u2029[\]]/.test(String(valor))) {
            throw new Error('Clave o valor inválido en los presets de llama.cpp.');
          }
          return `${clave} = ${valor}`;
        });
        if (lineas.length) presets.set(repo.toLowerCase(), lineas);
      }
      return presets;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return new Map();
}

async function generarPresets(actual?: Sesion, omitir?: string) {
  const presets = await leerPresets().catch(error => {
    registrarError(error, actual, '', false);
    return new Map<string, string[]>();
  });
  const archivo = path.join(raiz(), 'presets.ini');
  const { razonamiento } = getAjustesLocal();
  const secciones = [`[*]\nreasoning-effort = ${razonamiento}\nreasoning-budget = ${presupuestoRazonamiento[razonamiento]}`];
  if (presets.size) {
    for (const id of modelosEnDisco().keys()) {
      const opciones = presets.get(id.split(':', 1)[0].toLowerCase());
      if (opciones && id !== omitir) secciones.push(`[${id}]\n${opciones.join('\n')}`);
    }
  }
  const temporal = `${archivo}.${randomBytes(8).toString('hex')}.tmp`;
  try {
    await writeFile(temporal, ['version = 1', ...secciones].join('\n\n') + '\n', { mode: 0o600, flag: 'wx' });
    await rename(temporal, archivo);
  } finally {
    await rm(temporal, { force: true });
  }
  return archivo;
}

async function actualizarInventario(actual: Sesion) {
  try {
    await generarPresets(actual);
    const respuesta = await fetchMotor(actual, '/models?reload=1');
    await respuesta.body?.cancel();
  } catch (error) {
    if (!actual.cierre.signal.aborted) registrarError(error, actual, '', false);
  }
  if (sesion !== actual || actual.cierre.signal.aborted) return;
  await sincronizarProveedor(actual);
}

export async function getModelosLocales(): Promise<Modelo[]> {
  const actual = sesion;
  let modelos: Map<string, Modelo> | undefined;
  if (actual && !actual.cierre.signal.aborted && estado !== 'arrancando') {
    try {
      const activos = await leerModelos(actual);
      if (sesion === actual && !actual.cierre.signal.aborted) {
        modelos = new Map();
        for (const modelo of activos) {
          modelos.set(modelo.id, {
            id: modelo.id, estado: estadoModelo(modelo.status?.value),
            progreso: progresoModelo(modelo.status?.progress), vision: tieneVision(modelo), error: null,
          });
        }
        for (const [id, descarga] of actual.descargas) {
          const modelo = modelos.get(id);
          modelos.set(id, { id, estado: 'descargando', progreso: descarga.progreso ?? modelo?.progreso ?? null, vision: modelo?.vision ?? false, error: null });
        }
      }
    } catch (error) {
      if (sesion === actual && !actual.cierre.signal.aborted) throw error;
    }
  }
  modelos ??= modelosEnDisco();
  for (const [id, error] of erroresDescargas) {
    modelos.set(id, { id, estado: 'error', progreso: null, vision: modelos.get(id)?.vision ?? false, error });
  }
  return [...modelos.values()];
}

function finalizarDescarga(actual: Sesion, id: string, descarga: Descarga, fallo?: string) {
  if (actual.descargas.get(id) !== descarga) return;
  actual.descargas.delete(id);
  if (!actual.descargas.size) actual.seguimiento?.abort();
  if (actual.cierre.signal.aborted) return;
  if (fallo !== undefined) erroresDescargas.set(id, fallo.replaceAll(actual.key, '[redactado]'));
  void enCiclo(async () => {
    if (sesion !== actual || actual.cierre.signal.aborted) return;
    try {
      if (fallo === undefined) await actualizarInventario(actual);
    } catch (error) {
      if (!actual.cierre.signal.aborted) {
        console.warn('No se pudo sincronizar el proveedor local:', mensaje(error).replaceAll(actual.key, '[redactado]'));
      }
    } finally {
      await apagarTemporal(actual);
    }
  });
}

async function seguirDescargas(actual: Sesion, seguimiento: AbortController) {
  const signal = AbortSignal.any([actual.cierre.signal, seguimiento.signal]);
  let consultando = false;
  // Router SSE can miss a terminal event while a connection is opening or
  // reconnecting. Compare with the cache while waiting for events.
  const consulta = setInterval(async () => {
    if (consultando || signal.aborted) return;
    consultando = true;
    const descargas = [...actual.descargas];
    try {
      const modelos = new Map((await leerModelos(actual)).map(modelo => [modelo.id, modelo]));
      if (signal.aborted) return;
      for (const [id, descarga] of descargas) {
        const modelo = modelos.get(id) ?? (!id.includes(':')
          ? [...modelos.values()].find(item => item.id.startsWith(id + ':')) : undefined);
        if (modelo?.status?.value === 'downloading') {
          descarga.progreso = progresoModelo(modelo.status.progress) ?? descarga.progreso;
        } else {
          finalizarDescarga(actual, id, descarga, !modelo || modelo.status?.value === 'incomplete'
            ? `No se pudo completar la descarga de ${id}.` : undefined);
        }
      }
    } catch {
      // The next cache check or an SSE event can still report the outcome.
    } finally {
      consultando = false;
    }
  }, 5000);
  consulta.unref();
  try {
    while (!signal.aborted) {
      try {
        const respuesta = await fetchMotor(actual, '/models/sse', { signal });
        const reader = respuesta.body?.getReader();
        if (!reader) throw new Error('llama.cpp no devolvió un flujo de progreso.');
        const cancelar = () => { void reader.cancel().catch(() => {}); };
        signal.addEventListener('abort', cancelar, { once: true });
        try {
          const decoder = new TextDecoder();
          let datos = '';
          while (!signal.aborted) {
            const { value, done } = await reader.read();
            if (done) break;
            datos += decoder.decode(value, { stream: true });
            const lineas = datos.split(/\r?\n/);
            datos = lineas.pop() ?? '';
            for (const linea of lineas) {
              if (!linea.startsWith('data:')) continue;
              const evento = JSON.parse(linea.slice(5)) as {
                model: string;
                event: string;
                data?: { progress?: ProgresoArchivos; stopped?: boolean; error?: string };
              };
              const descarga = actual.descargas.get(evento.model);
              if (!descarga) continue;
              if (evento.event === 'download_progress') {
                // b13023 wraps file progress in data.progress in router mode.
                descarga.progreso = progresoModelo(evento.data?.progress ?? evento.data as ProgresoArchivos | undefined);
              } else if (evento.event === 'download_finished') {
                // GET /models refreshes the cache after the download worker exits.
                await leerModelos(actual);
                finalizarDescarga(actual, evento.model, descarga);
              } else if (evento.event === 'download_failed') {
                finalizarDescarga(actual, evento.model, descarga, evento.data?.stopped
                  ? `Se detuvo la descarga de ${evento.model}.`
                  : evento.data?.error || `No se pudo completar la descarga de ${evento.model}.`);
              }
            }
          }
        } finally {
          signal.removeEventListener('abort', cancelar);
          await reader.cancel().catch(() => {});
          reader.releaseLock();
        }
      } catch {
        // Reconnect while downloads are active. The cache check covers missed events.
      }
      if (!signal.aborted) await esperar(1000, undefined, { signal }).catch(() => {});
    }
  } finally {
    clearInterval(consulta);
  }
}

export function descargarModeloLocal(id: string) {
  return enCiclo(async () => {
    await encender(true);
    const actual = sesion;
    if (!actual) {
      if (errorServidor) {
        erroresDescargas.set(id, errorServidor);
        estado = 'apagado';
        errorServidor = null;
      }
      return;
    }
    if (actual.cierre.signal.aborted || actual.descargas.has(id)) return;
    erroresDescargas.delete(id);
    try {
      await fetchMotor(actual, '/models', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: id }),
      });
      if (actual.cierre.signal.aborted) return;
      actual.descargas.set(id, { progreso: null });
      if (!actual.seguimiento || actual.seguimiento.signal.aborted) {
        const seguimiento = new AbortController();
        actual.seguimiento = seguimiento;
        void seguirDescargas(actual, seguimiento);
      }
    } catch (error) {
      if (!actual.cierre.signal.aborted) erroresDescargas.set(id, mensaje(error).replaceAll(actual.key, '[redactado]'));
      await apagarTemporal(actual);
    }
  });
}

export function borrarModeloLocal(id: string) {
  return enCiclo(async () => {
    await encender(true, id);
    let actual = sesion;
    if (!actual || actual.cierre.signal.aborted) return false;
    const ruta = '/models?' + new URLSearchParams({ model: id });
    try {
      try {
        await fetchMotor(actual, ruta, { method: 'DELETE' });
      } catch (error) {
        if (mensaje(error) === `model name=${id} is not removable (not from cache)`) {
          // b13023 conserva el origen al recargar. Arranca sin esta sección para que DELETE use la caché.
          if (actual.descargas.size) throw new Error('Espera a que terminen las descargas para borrar este modelo.');
          const temporal = actual.temporal;
          await apagar();
          await encender(temporal, id);
          const reiniciada = sesion;
          if (!reiniciada || reiniciada.cierre.signal.aborted) return false;
          actual = reiniciada;
          try {
            await fetchMotor(actual, ruta, { method: 'DELETE' });
          } catch (errorBorrado) {
            await actualizarInventario(actual).catch(error => registrarError(error, actual, '', false));
            throw errorBorrado;
          }
        } else if (!erroresDescargas.has(id) || mensaje(error) !== `model name=${id} is not found`) {
          // llama.cpp may reject the download before it creates a model or any partial files.
          throw error;
        }
      }
      erroresDescargas.delete(id);
      actual.descargas.delete(id);
      if (!actual.descargas.size) actual.seguimiento?.abort();
      await actualizarInventario(actual);
      return true;
    } finally {
      await apagarTemporal(actual);
    }
  });
}

const rutaCatalogo = (directorio: string) => fileURLToPath(new URL(`../${directorio}modelos-locales.json`, import.meta.url));

export type FitLevel = 'si' | 'justo' | 'no';

export function calcularEncaje(ramMinMb: number, memoriaUtilizableMb: number): FitLevel {
  return ramMinMb <= memoriaUtilizableMb * 0.8 ? 'si' : ramMinMb <= memoriaUtilizableMb ? 'justo' : 'no';
}

export function memoriaUtilizableLocal(hardware: Pick<Hardware, 'ramTotalMb' | 'gpus'>, moe = false): number {
  const sistema = plataforma();
  const backend = motorInstalado()?.backend ?? backendSugerido(sistema, hardware.gpus);
  const vram = Math.max(0, ...hardware.gpus.filter(gpu => !backend.startsWith('cuda') || gpu.tipo === 'nvidia')
    .map(gpu => gpu.vramMb ?? 0));
  const vramContada = sistema !== 'darwin-arm64' && vram > 0 && (backend.startsWith('cuda') || backend === 'vulkan') ? vram : 0;
  if (moe) return vramContada + Math.max(0, hardware.ramTotalMb - 4096);
  if (sistema === 'darwin-arm64') return hardware.ramTotalMb * 0.75;
  return vramContada > 0 ? vramContada + hardware.ramTotalMb * 0.25 : hardware.ramTotalMb * 0.6;
}

async function leerCatalogoLocal(archivos = [
  rutaCatalogo('data/'), rutaCatalogo('../src/data/'),
]) {
  for (const archivo of archivos) {
    try {
      const catalogo = JSON.parse(await readFile(archivo, 'utf8')) as { version: number; modelos: EntradaCatalogo[] };
      if (catalogo.version !== 1 || !Array.isArray(catalogo.modelos)) throw new Error('El catálogo de modelos locales es inválido.');
      return catalogo.modelos;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return [];
}

export async function getMotorPrioridadLocal() {
  if (!alcanceMotorLocalEncendido()) return null;
  const catalogo = await leerCatalogoLocal().catch(() => []);
  if (!alcanceMotorLocalEncendido()) return null;
  const id = getAjustesLocal().modelo;
  const entrada = id ? catalogo.find(modelo => modelo.id.toLowerCase() === id.toLowerCase()) : undefined;
  const version = entrada ? entrada.version || entrada.id.split(':')[1] : undefined;
  const modelo = entrada?.nombre ? (version ? `${entrada.nombre} (${version})` : entrada.nombre) : id ?? 'local/auto';
  return { nombre: 'llama.cpp' as const, modelo };
}

export async function getCatalogoLocal(archivos?: string[]) {
  const entradas = await leerCatalogoLocal(archivos);
  if (!entradas.length) return [];
  const [hardware, modelos] = await Promise.all([detectarHardware(), getModelosLocales()]);
  const util = memoriaUtilizableLocal(hardware);
  const utilMoe = memoriaUtilizableLocal(hardware, true);
  const locales = new Map(modelos.map(modelo => [modelo.id.toLowerCase(), modelo]));
  const catalogo = entradas.map(entrada => {
    const modelo = locales.get(entrada.id.toLowerCase());
    return {
      ...entrada,
      encaja: calcularEncaje(entrada.ramMinMb, entrada.moe === true ? utilMoe : util),
      paraTuPc: false,
      estado: modelo?.estado ?? 'no',
      progreso: modelo?.progreso ?? null,
      error: modelo?.error ?? null,
    };
  });
  const porRepo = new Map<string, typeof catalogo>();
  for (const entrada of catalogo) {
    const repo = entrada.id.split(':', 1)[0].toLowerCase();
    const grupo = porRepo.get(repo);
    if (grupo) grupo.push(entrada);
    else porRepo.set(repo, [entrada]);
  }
  for (const grupo of porRepo.values()) {
    if (grupo.length < 2) continue;
    grupo.sort((a, b) => b.ramMinMb - a.ramMinMb);
    const elegida = grupo.find(entrada => entrada.encaja === 'si')
      ?? grupo.reverse().find(entrada => entrada.encaja === 'justo');
    if (elegida) elegida.paraTuPc = true;
  }
  return catalogo;
}

async function consultarHuggingFace<T>(ruta: string): Promise<T> {
  const respuesta = await fetch('https://huggingface.co/api/models' + ruta, { signal: AbortSignal.timeout(15_000) });
  if (!respuesta.ok) throw new Error(`Hugging Face respondió HTTP ${respuesta.status}.`);
  return await respuesta.json() as T;
}

export async function buscarRepositoriosLocal(q: string) {
  const params = new URLSearchParams({ search: q, filter: 'gguf', sort: 'downloads', direction: '-1', limit: '20' });
  const modelos = await consultarHuggingFace<{ id: string; downloads: number; likes: number }[]>('?' + params);
  return modelos.map(modelo => ({ repo: modelo.id, descargas: modelo.downloads, likes: modelo.likes }));
}

export async function buscarArchivosLocal(repo: string) {
  const datos = await consultarHuggingFace<{
    siblings?: { rfilename: string; size?: number; lfs?: { size?: number } }[];
  }>('/' + repo + '?blobs=true');
  const quants = new Map<string, number>();
  for (const archivo of datos.siblings ?? []) {
    const quant = quantGguf(archivo.rfilename.split('/').at(-1) ?? '');
    const bytes = archivo.size ?? archivo.lfs?.size ?? 0;
    if (quant) quants.set(quant, (quants.get(quant) ?? 0) + bytes);
  }
  return [...quants]
    .sort((a, b) => a[1] - b[1])
    .map(([quant, bytes]) => ({ id: `${repo}:${quant}`, quant, tamanoMb: Math.round(bytes / MB) }));
}
