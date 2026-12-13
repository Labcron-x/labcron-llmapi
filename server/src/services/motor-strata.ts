import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs, { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getDb, getSetting, setSetting } from '../db/index.js';
import { decrypt, encrypt } from '../lib/crypto.js';
import { endpointScopeForBaseUrl } from '../lib/endpoint-scope.js';
import { guardarPrioridad, leerPrioridad } from '../lib/orquestador-prioridad.js';
import { registerCustomModels } from './custom-model-register.js';
import { recordCustomModelTombstone } from './custom-model-tombstone.js';
import { alcanceMotorLocalEncendido, apagarMotorLocal, detectarHardware, puntajesModeloLocal } from './motor-local.js';

// Paquete = el `--model` de Strata para la familia elegida (Qwen4: compact/balanced/ultra; otras: Q4_K_M, SQ-10, ...).
export type Paquete = string;
export const nivelesRazonamientoStrata = ['off', 'low', 'medium', 'high'] as const;
type RazonamientoStrata = typeof nivelesRazonamientoStrata[number];
// memoriaGb: lo que Strata pide para correrlo (RAM, o tarjeta + RAM juntas si memoriaTotal); null en Qwen4 (usa su regla).
export type InfoPaquete = { id: Paquete; nombre: string; tamanoMb: number; descargaMb: number; vramIdealGb: number | null; memoriaGb: number | null; memoriaTotal: boolean; recomendado: boolean; encaja: 'si' | 'justo' | 'no' };
export type ModeloStrata = { id: string; nombre: string; descripcion: string };
export type ActualizacionesStrata = {
  revisado: string;
  hayActualizacion: boolean;
  descargaBytes: number;
  componentes: {
    id: string; nombre: string; instalado: string | null; disponible: string | null;
    estado: 'al-dia' | 'disponible' | 'otro'; descargaBytes: number;
  }[];
};
export type EstadoStrata = {
  soportado: boolean; instalado: boolean; version: string | null;
  tarea: { tipo: 'instalar' | 'encender' | 'actualizar'; registro: string[] } | null;
  servidor: { estado: 'apagado' | 'arrancando' | 'encendido' | 'error'; puerto: number; error: string | null };
  modelo: { id: string | null; familia: string; paquete: Paquete; descargado: boolean };
  modelos: ModeloStrata[];
  paquetes: InfoPaquete[];
  listos: { modelo: string; nombre: string; paquete: string; encaja: 'si' | 'justo' | 'no' }[];
  /** Tamaños con archivos en la carpeta de datos (completos o a medias), con lo que ocupan; se desinstalan de a uno. */
  instalados: { modelo: string; nombre: string; tamano: string | null; gb: number }[];
  ajustes: { enRouter: boolean; puerto: number; modelo: string; paquete: Paquete; razonamiento: RazonamientoStrata };
  hardware: { ramGb: number; vramGb: number | null; recomendado: Paquete };
  conflictoMotorLocal: boolean;
  almacenamiento: { carpeta: string; automatica: boolean; libresGb: number; necesariosGb: number; alcanza: boolean; opciones: OpcionCarpeta[] };
  descarga: { descargadosGb: number; totalGb: number } | null;
  actualizaciones: ActualizacionesStrata | null;
};
export type MonitorStrata =
  | { encendido: false }
  | {
    encendido: true;
    actualizado: number;
    modelo: { nombre: string; contextoMax: number; backend: string | null };
    vivo: {
      estado: 'idle' | 'reading' | 'generating' | 'queued' | 'unloaded' | 'error';
      enCola: number;
      promptLeido: number | null;
      promptTotal: number | null;
      generados: number | null;
      maxTokens: number | null;
      reusados: number | null;
      segundos: number | null;
      tokS: number | null;
    };
    hardware: {
      gpu: string | null;
      gpuUso: number | null;
      vramUsadaMb: number | null;
      vramTotalMb: number | null;
      gpuTempC: number | null;
      gpuW: number | null;
      gpuWMax: number | null;
      cpuUso: number | null;
      ramUsadaMb: number | null;
      ramTotalMb: number | null;
    };
    historial: { tokS: number[]; gpuUso: number[] };
    peticiones: {
      id: string;
      hora: number;
      fin: string | null;
      promptTokens: number;
      reusados: number;
      salida: number;
      prefillTokS: number | null;
      decodeTokS: number | null;
      segundos: number;
    }[];
    totales: { peticiones: number; promptTokens: number; salidaTokens: number };
  };
export type OpcionCarpeta = { carpeta: string; libresGb: number; alcanza: boolean };
const EN_ROUTER = 'strata_en_router';
const enRouter = () => getSetting(EN_ROUTER) !== '0';
const CARPETA = 'strata_carpeta';
// Strata pide la descarga más 8 GB de margen (DISK_ROOM_GB en strata_cli/launch/catalog.py).
const MARGEN_GB = 8;
const SIN_AVANCE_MS = 20 * 60_000;
const TOPE_MS = 24 * 60 * 60_000;
const PORT = 'strata_puerto';
const PACKAGE = 'strata_paquete';
const MODELO = 'strata_modelo';
const DESCARGADOS = 'strata_descargados';
const RAZONAMIENTO = 'strata_razonamiento';
const KEY = 'strata_api_key';
const PAUSED = 'strata_modelos_pausados';
const LABEL = 'Strata (local)';
const supported = () => os.platform() === 'win32' && os.arch() === 'x64';
const strataBase = () => path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Strata');
const strataRoot = () => path.join(strataBase(), 'terminal', 'current');
const carpetaPorDefecto = () => path.join(strataBase(), 'Strata-data');
const carpetaParcial = () => path.join(strataBase(), 'components', '.updates', 'partial');
// Rutas de Windows: comparar y partir con path.win32 para que valga igual en cualquier sistema.
const misma = (a: string, b: string) => path.win32.normalize(a).toLowerCase() === path.win32.normalize(b).toLowerCase();
const redondear = (n: number) => Math.round(n * 10) / 10;
const ultimasPiezas = new Map<string, number>();
// Strata baja con varias conexiones y cada una escribe en su posición del .part: el tamaño del .part salta casi al
// final en los primeros minutos. Lo bajado de verdad está en <archivo>.part.chunks ({ v: 1, total, chunk, done: [[desde, hasta]] }).
function bytesDePiezas(archivo: string, tamanoParte = 0): number {
  try {
    const datos = JSON.parse(readFileSync(archivo, 'utf8')) as { v?: unknown; total?: unknown; chunk?: unknown; done?: unknown };
    const { total, chunk, done } = datos;
    if (datos.v !== 1 || typeof total !== 'number' || typeof chunk !== 'number' || !Array.isArray(done)) throw new Error('formato');
    let bytes = 0;
    for (const tramo of done) if (Array.isArray(tramo)) bytes += Math.max(0, Math.min(Number(tramo[1]) * chunk, total) - Number(tramo[0]) * chunk);
    const piezas = Number.isFinite(bytes) ? bytes : 0;
    // Sin ninguna pieza anotada todavía, el tamaño del .part es la única pista del avance.
    const valor = Math.min(done.length === 0 && tamanoParte > 0 && tamanoParte < total ? tamanoParte : piezas, total);
    ultimasPiezas.set(archivo, valor);
    return valor;
  } catch { return ultimasPiezas.get(archivo) ?? 0; } // leído a medio escribir: quedarse con lo último que se leyó bien
}
function contarBytes(dir: string): number {
  let total = 0;
  let entradas;
  try { entradas = readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
  const nombres = new Set(entradas.map(entrada => entrada.name));
  for (const entrada of entradas) {
    const ruta = path.join(dir, entrada.name);
    if (entrada.isDirectory()) { total += contarBytes(ruta); continue; }
    if (!entrada.isFile() || entrada.name.endsWith('.part.chunks')) continue;
    if (entrada.name.endsWith('.part') && nombres.has(`${entrada.name}.chunks`)) {
      // El mapa de piezas puede quedarse vacío mientras Strata baja de corrido: entonces cuenta el tamaño del .part.
      let tamano = 0;
      try { tamano = statSync(ruta).size; } catch { /* desapareció mientras se contaba */ }
      total += bytesDePiezas(`${ruta}.chunks`, tamano);
      continue;
    }
    try { total += statSync(ruta).size; } catch { /* archivo que desapareció mientras se contaba */ }
  }
  return total;
}
const cacheBytes = new Map<string, { en: number; bytes: number }>();
// El panel sondea cada 2 s: no recorrer la carpeta del modelo en cada consulta.
function bytesDe(dir: string, fresco = false): number {
  const guardado = cacheBytes.get(dir.toLowerCase());
  if (!fresco && guardado && Date.now() - guardado.en < 3000) return guardado.bytes;
  const bytes = contarBytes(dir); cacheBytes.set(dir.toLowerCase(), { en: Date.now(), bytes }); return bytes;
}
function libresGbEn(dir: string): number {
  try { const s = fs.statfsSync(path.win32.parse(dir).root || dir); return redondear((s.bavail * s.bsize) / 1e9); } catch { return 0; }
}
let cacheUnidades: { en: number; raices: string[] } | null = null;
function unidades(): string[] {
  if (cacheUnidades && Date.now() - cacheUnidades.en < 30_000) return cacheUnidades.raices;
  const raices: string[] = [];
  for (let letra = 67; letra <= 90; letra++) {
    const raiz = `${String.fromCharCode(letra)}:\\`;
    if (!existsSync(raiz)) continue;
    try { const s = fs.statfsSync(raiz); if (s.blocks * s.bsize >= 1e9) raices.push(raiz); } catch { /* unidad sin disco o sin permiso */ }
  }
  cacheUnidades = { en: Date.now(), raices };
  return raices;
}
/** Solo para pruebas: olvidar discos y tamaños medidos. */
export function reiniciarCachesStrata(): void { cacheBytes.clear(); cacheUnidades = null; ultimasPiezas.clear(); }
const carpetaDeUnidad = (raiz: string) => misma(path.win32.parse(carpetaPorDefecto()).root, raiz) ? carpetaPorDefecto() : path.win32.join(raiz, 'Strata-data');
function almacenamiento(descargaGb: number): EstadoStrata['almacenamiento'] {
  const necesarios = (carpeta: string) => redondear(Math.max(descargaGb - bytesDe(carpeta) / 1e9, 0) + MARGEN_GB);
  const opcion = (carpeta: string): OpcionCarpeta => { const libresGb = libresGbEn(carpeta); return { carpeta, libresGb, alcanza: libresGb >= necesarios(carpeta) }; };
  const opciones = unidades().map(raiz => opcion(carpetaDeUnidad(raiz)));
  const guardada = getSetting(CARPETA);
  let elegida: OpcionCarpeta;
  if (guardada) elegida = opciones.find(o => misma(o.carpeta, guardada)) ?? opcion(guardada);
  else {
    const porDefecto = opciones.find(o => misma(o.carpeta, carpetaPorDefecto())) ?? opcion(carpetaPorDefecto());
    const porEspacio = [...opciones].sort((a, b) => b.libresGb - a.libresGb);
    elegida = porDefecto.alcanza ? porDefecto : porEspacio.find(o => o.alcanza) ?? porEspacio[0] ?? porDefecto;
  }
  return { carpeta: elegida.carpeta, automatica: !guardada, libresGb: elegida.libresGb, necesariosGb: necesarios(elegida.carpeta), alcanza: elegida.alcanza, opciones };
}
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
const baseUrlStrata = (puerto = port()) => `http://127.0.0.1:${puerto}/v1`;

export function esEndpointStrata(baseUrl: string): boolean {
  const scope = endpointScopeForBaseUrl(baseUrl);
  if (!/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(scope)) return false;
  try { return scope === endpointScopeForBaseUrl(baseUrlStrata()); }
  catch { return false; } // El proveedor también se puede usar sin abrir la base de Labcron.
}

export function getRazonamientoStrata(): RazonamientoStrata {
  const nivel = getSetting(RAZONAMIENTO);
  return nivel === 'off' || nivel === 'medium' || nivel === 'high' ? nivel : 'low';
}

export function strataActivo(): boolean {
  return state === 'arrancando' || state === 'encendido';
}

const QWEN4 = 'qwen4-35b-a3b';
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
    return { ...info, descargaMb: info.tamanoMb + 11520 + 375, memoriaGb: null, memoriaTotal: false, recomendado: info.id === recomendado && encaja !== 'no', encaja };
  });
  return { recomendado, paquetes };
}

// Otros modelos que Strata 0.1.75 sabe correr (`setup.py --family/--model`). Datos de su propio código: `ram_gb` de
// OWN_PATH_FAMILIES (ornith, qwen36), LING32_FAMILIES, `inkling_fit.BUILDS` (footprint_gb = file_gb) y MODELS (gyro:
// `mem_total`, tarjeta + RAM juntas). Descarga = tamaño del archivo (Ling: 86,85 GB en `ling32_fit.py`). Fuera quedan las
// Desde T164 entran los tamaños que piden hasta 64 GB (Strata 0.1.79); fuera quedan nvfp4 (80 GB), Unsloth Q5+ (108 GB+)
// y Hy4-Flash SQ-96/SQ-128 y GGUF (96 GB+).
type TamanoOtro = { id: string; descargaGb: number; memoriaGb: number; vramIdealGb: number; total?: boolean };
const otrosModelos: (ModeloStrata & { tamanos: TamanoOtro[] })[] = [
  { id: 'inkling-2-mini', nombre: 'Inkling-2-Mini', descripcion: '26B MoE (3,4B activos): razonamiento y agentes, el más liviano', tamanos: [
    { id: 'SQ-10', descargaGb: 10.47, memoriaGb: 11, vramIdealGb: 12 },
    { id: 'GSQ-RCO-IQ3_S', descargaGb: 11.43, memoriaGb: 12, vramIdealGb: 12 },
    { id: 'SQ-15', descargaGb: 14.35, memoriaGb: 15, vramIdealGb: 20 },
    { id: 'UD-Q4_K_XL', descargaGb: 17.63, memoriaGb: 18, vramIdealGb: 24 },
    { id: 'SQ-20', descargaGb: 19.37, memoriaGb: 20, vramIdealGb: 24 },
  ] },
  { id: 'ornith', nombre: 'Ornith-1.5-35B-A3B', descripcion: '35B MoE (3B activos), misma base que Qwen3.6-35B-A3B', tamanos: [
    { id: 'Q4_K_M', descargaGb: 21.71, memoriaGb: 21.7, vramIdealGb: 24 },
    { id: 'Q5_K_M', descargaGb: 25.35, memoriaGb: 25.3, vramIdealGb: 32 },
    { id: 'Q6_K', descargaGb: 29.21, memoriaGb: 29.2, vramIdealGb: 32 },
  ] },
  { id: 'qwen36', nombre: 'Qwen3.6-35B-A3B', descripcion: '35B MoE (3B activos) de Qwen, lee imágenes', tamanos: [
    { id: 'UD-Q4_K_XL', descargaGb: 22.85, memoriaGb: 32, vramIdealGb: 24 },
  ] },
  { id: 'ling-3.2-air', nombre: 'Ling-3.2-Air', descripcion: '104B MoE (7,4B activos); descarga de 87 GB y lento con poca memoria (5-9 t/s)', tamanos: [
    { id: 'SQ-96', descargaGb: 86.85, memoriaGb: 16, vramIdealGb: 32 },
  ] },
  { id: 'gyro', nombre: 'Qwen3.8-Flash-Next (Gyro)', descripcion: 'el modelo grande de Qwen en sus versiones más chicas; lento', tamanos: [
    { id: 'Gyro-S', descargaGb: 58.5, memoriaGb: 27.6, vramIdealGb: 32, total: true },
    { id: 'Gyro-M', descargaGb: 92, memoriaGb: 35, vramIdealGb: 32, total: true },
  ] },
  { id: 'qwen', nombre: 'Qwen3.8-Flash-Next', descripcion: 'el modelo grande de Qwen, original; con 64 GB Strata recomienda IQ3_S', tamanos: [
    { id: 'Q2_0', descargaGb: 66.4, memoriaGb: 48, vramIdealGb: 32, total: true },
    { id: 'IQ2_XS', descargaGb: 68, memoriaGb: 48, vramIdealGb: 32, total: true },
    { id: 'IQ3_XXS', descargaGb: 75.8, memoriaGb: 60, vramIdealGb: 32, total: true },
    { id: 'IQ3_S', descargaGb: 83.6, memoriaGb: 62, vramIdealGb: 32, total: true },
  ] },
  { id: 'swift', nombre: 'Swift 1.5', descripcion: 'Qwen3.8-Flash-Next afinado por UkisAI: piensa ~60 % menos y responde antes', tamanos: [
    { id: 'IQ2_XS', descargaGb: 68.2, memoriaGb: 48, vramIdealGb: 32, total: true },
    { id: 'IQ3_XXS', descargaGb: 76, memoriaGb: 60, vramIdealGb: 32, total: true },
    { id: 'IQ3_S', descargaGb: 83.7, memoriaGb: 62, vramIdealGb: 32, total: true },
  ] },
  { id: 'coder', nombre: 'Qwen3.8-Flash-Next Coder', descripcion: 'la mitad de los expertos (código, herramientas, imágenes): más rápido, flojo fuera de código', tamanos: [
    { id: 'IQ1_M', descargaGb: 58.4, memoriaGb: 32, vramIdealGb: 32, total: true },
  ] },
  { id: 'unsloth', nombre: 'Qwen3.8-Flash-Next (Unsloth)', descripcion: 'cuantizaciones de Unsloth; Strata recomienda UD-Q4_K_XL o UD-IQ4_XS', tamanos: [
    { id: 'UD-IQ1_M', descargaGb: 68, memoriaGb: 48, vramIdealGb: 32, total: true },
    { id: 'UD-Q2_0', descargaGb: 70.5, memoriaGb: 48, vramIdealGb: 32, total: true },
    { id: 'UD-IQ2_XS', descargaGb: 75.8, memoriaGb: 48, vramIdealGb: 32, total: true },
    { id: 'UD-Q2_K_XL', descargaGb: 79.6, memoriaGb: 48, vramIdealGb: 32, total: true },
    { id: 'UD-IQ3_XXS', descargaGb: 83.6, memoriaGb: 48, vramIdealGb: 32, total: true },
    { id: 'UD-Q3_K_XL', descargaGb: 89.5, memoriaGb: 48, vramIdealGb: 32, total: true },
    { id: 'UD-IQ4_XS', descargaGb: 93.7, memoriaGb: 48, vramIdealGb: 32, total: true },
    { id: 'UD-IQ4_XS-v31', descargaGb: 93.7, memoriaGb: 48, vramIdealGb: 32, total: true },
    { id: 'UD-Q4_K_XL', descargaGb: 111.3, memoriaGb: 48, vramIdealGb: 32, total: true },
  ] },
  { id: 'hy4-flash', nombre: 'Hy4-Flash (Tencent)', descripcion: '220B MoE (12B activos): muy grande, lee parte del modelo del disco; lento', tamanos: [
    { id: 'SQ-64', descargaGb: 62.03, memoriaGb: 32, vramIdealGb: 32 },
  ] },
];
const modelosStrata: ModeloStrata[] = [
  { id: QWEN4, nombre: 'Qwen4-35B-A3B', descripcion: '35B MoE (3B activos), lee imágenes; el de siempre' },
  ...otrosModelos.map(({ id, nombre, descripcion }) => ({ id, nombre, descripcion })),
];
const modeloDe = (valor: string | undefined) => modelosStrata.some(m => m.id === valor) ? valor! : QWEN4;
/** Strata los corre si la RAM (o tarjeta + RAM, en Gyro) alcanza a lo que pide (`ram >= ram_gb` en su setup.py); con
 *  menos de 4 GB de sobra para Windows y el resto de la PC se marca «justo». */
export function evaluarOtroModelo(familia: string, ramGb: number, vramGb: number | null) {
  const tamanos = otrosModelos.find(m => m.id === familia)?.tamanos ?? [];
  const evaluados = tamanos.map(t => {
    const memoria = t.total ? ramGb + (vramGb ?? 0) : ramGb;
    const encaja: InfoPaquete['encaja'] = memoria - 4 >= t.memoriaGb ? 'si' : memoria >= t.memoriaGb ? 'justo' : 'no';
    return { t, encaja };
  });
  const recomendado = [...evaluados].reverse().find(e => e.encaja === 'si')?.t.id
    ?? evaluados.find(e => e.encaja === 'justo')?.t.id ?? tamanos[0]?.id ?? '';
  const paquetes: InfoPaquete[] = evaluados.map(({ t, encaja }) => ({
    id: t.id, nombre: t.id, tamanoMb: Math.round(t.descargaGb * 1024), descargaMb: Math.round(t.descargaGb * 1000),
    vramIdealGb: t.vramIdealGb, memoriaGb: t.memoriaGb, memoriaTotal: Boolean(t.total), recomendado: t.id === recomendado && encaja !== 'no', encaja,
  }));
  return { recomendado, paquetes };
}
function descargados(): string[] {
  try { const lista: unknown = JSON.parse(getSetting(DESCARGADOS) ?? '[]'); return Array.isArray(lista) ? lista.filter((x): x is string => typeof x === 'string') : []; }
  catch { return []; }
}
// Tamaños ya bajados para encender desde Arranque: las marcas de `descargados()` y los Qwen4 con su .done en la carpeta.
// Archivos de un tamaño: los .strata/.gguf del modelo (completos o .part), sin los compartidos entre tamaños
// (visión, PLE, borrador dflash). Su «tamaño» es el nombre sin extensión, p. ej. Qwen4-35B-A3B-Compact.
const COMPARTIDO = /vision|ple|dflash|mmproj/i;
function tamanosEn(dir: string): { tamano: string; bytes: number }[] {
  let nombres: string[];
  try { nombres = readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile()).map(e => e.name); } catch { return []; }
  const tamanos = new Map<string, number>();
  for (const nombre of nombres) {
    const m = /^(.+)\.(strata|gguf)(\.part)?$/.exec(nombre);
    if (!m || COMPARTIDO.test(m[1])) continue;
    let bytes = 0;
    try { bytes = statSync(path.join(dir, nombre)).size; } catch { /* desapareció */ }
    tamanos.set(m[1], (tamanos.get(m[1]) ?? 0) + bytes);
  }
  return [...tamanos].map(([tamano, bytes]) => ({ tamano, bytes }));
}
function modelosInstalados(carpeta: string): EstadoStrata['instalados'] {
  return modelosStrata.flatMap(m => {
    const dir = path.win32.join(carpeta, 'models', m.id);
    const total = bytesDe(dir);
    if (total <= 0) return [];
    const tamanos = tamanosEn(dir);
    // Un solo tamaño: al quitarlo se va todo (también lo compartido), así que se muestra lo que ocupa la carpeta.
    if (tamanos.length <= 1) return [{ modelo: m.id, nombre: m.nombre, tamano: tamanos[0]?.tamano ?? null, gb: redondear(total / 1e9) }];
    return tamanos.map(t => ({ modelo: m.id, nombre: m.nombre, tamano: t.tamano, gb: redondear(t.bytes / 1e9) }));
  });
}
// Para las marcas de «listo»: «SQ-20» y «Inkling-2-Mini-SQv2-20» comparan igual sin guiones ni «v2».
const normal = (texto: string) => texto.toLowerCase().replace(/v\d+/g, '').replace(/[^a-z0-9]/g, '');
// Borra un tamaño de un modelo (sus archivos) o, si es el último o no se indica, toda la carpeta del modelo. Con Strata apagado.
export async function desinstalarModeloStrata(familia: string, tamano?: string): Promise<EstadoStrata> {
  if (!modelosStrata.some(m => m.id === familia)) throw new Error('Strata no tiene ese modelo.');
  if (task || strataActivo()) throw new Error('Apaga Strata para desinstalar un modelo.');
  const { carpeta } = (await getEstadoStrata()).almacenamiento;
  const dir = path.win32.join(carpeta, 'models', familia);
  const tamanos = tamanosEn(dir);
  if (tamano !== undefined && !tamanos.some(t => t.tamano === tamano)) throw new Error('Ese tamaño no está descargado.');
  const todo = tamano === undefined || tamanos.length <= 1;
  if (todo) {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  } else {
    let nombres: string[] = [];
    try { nombres = readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile()).map(e => e.name); } catch { /* carpeta que desapareció */ }
    const prefijos = [`${tamano}.strata`, `${tamano}.gguf`];
    for (const nombre of nombres) if (prefijos.some(p => nombre.startsWith(p))) fs.rmSync(path.join(dir, nombre), { force: true, maxRetries: 3 });
  }
  cacheBytes.delete(dir.toLowerCase());
  const info = modelosStrata.find(m => m.id === familia)!;
  setSetting(DESCARGADOS, JSON.stringify(descargados().filter(llave => {
    const [f, p = ''] = llave.split(':');
    if (f !== familia) return true;
    if (todo) return false;
    const paquete = familia === QWEN4 ? paqueteInfo.find(x => x.id === p)?.nombre ?? p : p;
    return !normal(tamano!).endsWith(normal(paquete)) && !normal(tamano!).endsWith(normal(`${info.nombre}${paquete}`));
  })));
  return getEstadoStrata();
}
function modelosListos(ramGb: number, vramGb: number | null, carpeta: string): EstadoStrata['listos'] {
  const llaves = new Set(descargados());
  for (const info of paqueteInfo) {
    if (existsSync(path.join(carpeta, 'models', QWEN4, `Qwen4-35B-A3B-${info.nombre}.strata.done`))) llaves.add(`${QWEN4}:${info.id}`);
  }
  const listos: EstadoStrata['listos'] = [];
  for (const llave of llaves) {
    const [familia, paquete] = llave.split(':');
    if (!familia || !paquete) continue;
    const modelo = modelosStrata.find(m => m.id === familia);
    if (!modelo) continue;
    const { paquetes } = familia === QWEN4 ? evaluarPaquetes(ramGb, vramGb) : evaluarOtroModelo(familia, ramGb, vramGb);
    const info = paquetes.find(p => p.id === paquete);
    if (!info) continue;
    listos.push({ modelo: familia, nombre: modelo.nombre, paquete, encaja: info.encaja });
  }
  return listos;
}
let task: EstadoStrata['tarea'] = null;
let state: EstadoStrata['servidor']['estado'] = 'apagado';
let error: string | null = null;
let modelId: string | null = null;
let currentPackage: Paquete | null = null;
let currentFamily: string | null = null;
let child: ChildProcess | undefined;
let startedByLabcron = false;
let closing = false;
// Última revisión de actualizaciones (manual o diaria), para mostrarla al abrir el panel.
let actualizaciones: ActualizacionesStrata | null = null;
let timersRevision: NodeJS.Timeout[] = [];
// carpeta: la del modelo que se descarga (<datos>/models/<familia>), no toda la carpeta de Strata (tiene otros modelos).
let ultimaAdopcion = 0;

/** Para la fila «Modelo local» de la prioridad de agentes: el modelo que sirve Strata, solo si está encendido. */
export function getMotorPrioridadStrata() {
  if (state !== 'encendido') return null;
  const familia = currentFamily ?? modelId;
  const nombre = modelosStrata.find(m => m.id === familia)?.nombre ?? modelId ?? familia ?? 'Strata';
  const paquete = paqueteInfo.find(p => p.id === currentPackage)?.nombre;
  return { nombre: 'Strata' as const, modelo: paquete ? `${nombre} · ${paquete}` : nombre };
}
let enCurso: { carpeta: string; totalGb: number } | null = null;
const key = () => { const saved = getSetting(KEY); if (saved) { const sealed = JSON.parse(saved) as { encrypted: string; iv: string; authTag: string }; return decrypt(sealed.encrypted, sealed.iv, sealed.authTag); } const value = randomBytes(32).toString('hex'); setSetting(KEY, JSON.stringify(encrypt(value))); return value; };
export function claveStrata(): string { return key(); }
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
  const db = getDb(); const scope = endpointScopeForBaseUrl(baseUrlStrata());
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
    const scope = endpointScopeForBaseUrl(baseUrlStrata());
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
  // Apagado para este router pero quizá encendido por otro (reinicio a mitad de una carga): revisar cada 10 s.
  if (process.env.NODE_ENV !== 'test' && state === 'apagado' && !task && Date.now() - ultimaAdopcion > 10_000) { ultimaAdopcion = Date.now(); void adoptarStrataEnCurso(); }
  const detected = await detectarHardware();
  const ramGb = Number((detected.ramTotalMb / 1024).toFixed(1));
  const nvidia = detected.gpus.filter(gpu => gpu.tipo === 'nvidia' && gpu.vramMb !== null);
  const vramGb = nvidia.length ? Number((Math.max(...nvidia.map(gpu => gpu.vramMb!)) / 1024).toFixed(1)) : null;
  const familia = modeloDe(getSetting(MODELO));
  const { recomendado, paquetes } = familia === QWEN4 ? evaluarPaquetes(ramGb, vramGb) : evaluarOtroModelo(familia, ramGb, vramGb);
  // Un paquete guardado que no cabe en esta PC (o que es de otro modelo) no se usa: se preselecciona el recomendado.
  const guardado = getSetting(PACKAGE);
  const idGuardado = guardado ? (familia === QWEN4 ? packageOf(guardado) : guardado) : null;
  const elegido = idGuardado && paquetes.some(p => p.id === idGuardado && p.encaja !== 'no') ? idGuardado : recomendado;
  const info = paquetes.find(p => p.id === elegido) ?? paquetes[0];
  const paqueteModelo = state === 'encendido' && currentPackage ? paquetes.find(p => p.id === currentPackage) ?? info : info;
  const espacio = almacenamiento(descargaGbDe(info));
  const descargado = descargados().includes(`${familia}:${paqueteModelo.id}`)
    || (familia === QWEN4 && existsSync(path.join(espacio.carpeta, 'models', QWEN4, `Qwen4-35B-A3B-${paqueteModelo.nombre}.strata.done`)));
  const descarga = task?.tipo === 'encender' && enCurso
    ? { descargadosGb: Math.min(redondear(bytesDe(enCurso.carpeta) / 1e9), enCurso.totalGb), totalGb: enCurso.totalGb } : null;
  return { soportado: supported(), instalado: installReady(), version: version(), tarea: task && { ...task, registro: [...task.registro] }, servidor: { estado: state, puerto: port(), error }, modelo: { id: state === 'encendido' ? modelId : null, familia: state === 'encendido' && currentFamily ? currentFamily : familia, paquete: paqueteModelo.id, descargado }, modelos: modelosStrata, paquetes, listos: modelosListos(ramGb, vramGb, espacio.carpeta), instalados: modelosInstalados(espacio.carpeta), ajustes: { enRouter: enRouter(), puerto: port(), modelo: familia, paquete: elegido, razonamiento: getRazonamientoStrata() }, hardware: { ramGb, vramGb, recomendado }, conflictoMotorLocal: Boolean(alcanceMotorLocalEncendido()), almacenamiento: espacio, descarga, actualizaciones };
}

export class ClaveStrataRechazadaError extends Error {}

export async function leerMonitorStrata(): Promise<MonitorStrata> {
  if (state !== 'encendido' || !installReady()) return { encendido: false };

  const clave = key();
  const respuesta = await fetch(`http://127.0.0.1:${port()}/metrics`, {
    headers: { Authorization: `Bearer ${clave}` },
    signal: AbortSignal.timeout(2500),
  });
  if (respuesta.status === 401) throw new ClaveStrataRechazadaError();
  if (!respuesta.ok) throw new Error('Strata no responde.');

  const esObjeto = (valor: unknown): valor is Record<string, unknown> =>
    valor !== null && typeof valor === 'object' && !Array.isArray(valor);
  const objeto = (valor: unknown) => esObjeto(valor) ? valor : {};
  const numero = (valor: unknown) => typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
  const cadena = (valor: unknown) => typeof valor === 'string' ? valor.replaceAll(clave, '[redactado]') : null;
  const enMb = (valor: unknown) => {
    const bytes = numero(valor);
    return bytes === null ? null : Math.round(bytes / 1048576);
  };
  const serie = (valor: unknown): number[] => Array.isArray(valor) ? valor.filter(Number.isFinite).slice(-60) : [];
  const datos = objeto(await respuesta.json());
  const engine = objeto(datos.engine);
  const live = objeto(datos.live);
  const hardware = objeto(datos.hardware);
  const history = objeto(datos.history);
  const totals = objeto(datos.totals);
  const estados = ['idle', 'reading', 'generating', 'queued', 'unloaded', 'error'] as const;
  const vatios = numero(hardware.gpu_power);
  const peticiones = Array.isArray(datos.requests) ? datos.requests.filter(esObjeto).slice(0, 10) : [];

  return {
    encendido: true,
    actualizado: Date.now(),
    modelo: {
      nombre: cadena(engine.model) ?? '',
      contextoMax: numero(engine.max_context) ?? 0,
      backend: cadena(engine.backend),
    },
    vivo: {
      estado: estados.find(estado => estado === live.state) ?? 'idle',
      enCola: numero(live.queued) ?? 0,
      promptLeido: numero(live.prompt_read),
      promptTotal: numero(live.prompt_total),
      generados: numero(live.generated),
      maxTokens: numero(live.max_tokens),
      reusados: numero(live.reused),
      segundos: numero(live.elapsed_s),
      tokS: numero(live.tok_s),
    },
    hardware: {
      gpu: cadena(objeto(datos.hardware_static).gpu_name),
      gpuUso: numero(hardware.gpu_util),
      vramUsadaMb: enMb(hardware.gpu_mem_used),
      vramTotalMb: enMb(hardware.gpu_mem_total),
      gpuTempC: numero(hardware.gpu_temp),
      gpuW: vatios === null ? null : numero(redondear(vatios)),
      gpuWMax: numero(hardware.gpu_power_limit),
      cpuUso: numero(hardware.cpu),
      ramUsadaMb: enMb(hardware.ram_used),
      ramTotalMb: enMb(hardware.ram_total),
    },
    historial: { tokS: serie(history.tok_s), gpuUso: serie(history.gpu_util) },
    peticiones: peticiones.map(peticion => {
      const promptTokens = numero(peticion.prompt_tokens) ?? 0;
      const reusados = numero(peticion.reused) ?? 0;
      const promptMs = numero(peticion.prompt_ms);
      return {
        id: cadena(peticion.id) ?? '',
        hora: numero((numero(peticion.time) ?? 0) * 1000) ?? 0,
        fin: cadena(peticion.finish),
        promptTokens,
        reusados,
        salida: numero(peticion.output_tokens) ?? 0,
        prefillTokS: promptMs !== null && promptMs > 0 ? numero(redondear((promptTokens - reusados) / (promptMs / 1000))) : null,
        decodeTokS: numero(peticion.decode_tok_s),
        segundos: numero(peticion.duration_s) ?? 0,
      };
    }),
    totales: {
      peticiones: numero(totals.requests) ?? 0,
      promptTokens: numero(totals.prompt_tokens) ?? 0,
      salidaTokens: numero(totals.output_tokens) ?? 0,
    },
  };
}

const descargaGbDe = (info: InfoPaquete) => redondear(info.descargaMb / 1000);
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
export async function encenderStrata(): Promise<void> {
  if (task) throw new Error('Ya hay una tarea en curso.');
  if (!supported() || !installReady()) throw new Error('Strata no está instalado o no es compatible.');
  const estado = await getEstadoStrata();
  if (task) throw new Error('Ya hay una tarea en curso.');
  const { carpeta, alcanza, necesariosGb, libresGb } = estado.almacenamiento;
  if (!alcanza) throw new Error(`No hay espacio: hacen falta ${necesariosGb} GB y hay ${libresGb} GB libres en ${carpeta}. Elige otro disco.`);
  const selected = estado.ajustes.paquete;
  const familia = estado.ajustes.modelo;
  const info = estado.paquetes.find(p => p.id === selected) ?? estado.paquetes[0];
  // Fijar la carpeta desde la primera descarga: si después cambia el espacio libre, no se vuelve a bajar en otro disco.
  if (estado.almacenamiento.automatica) setSetting(CARPETA, carpeta);
  task = { tipo: 'encender', registro: [] }; state = 'arrancando'; error = null; startedByLabcron = true;
  enCurso = { carpeta: path.win32.join(carpeta, 'models', familia), totalGb: descargaGbDe(info) };
  void (async () => { try {
    if (alcanceMotorLocalEncendido()) await apagarMotorLocal();
    if (closing) return;
    const secret = key(); const p = port();
    const launch = runStrata(['launch','--family',familia,'--model',selected,'--data-dir',carpeta,'--yes','--restart','--no-tui','--access','local','--port',String(p),'--api-key-env','LABCRON_STRATA_KEY','--output','json'], secret);
    child = launch;
    let ultimoAvance = Date.now();
    const salida = (d: unknown) => { ultimoAvance = Date.now(); log(String(d).trim()); };
    child.stdout?.on('data', salida); child.stderr?.on('data', salida);
    let launchClosed = launch.exitCode !== null || launch.signalCode !== null;
    let launchCode = launch.exitCode;
    launch.once('close', code => { launchClosed = true; launchCode = code; ultimoAvance = Date.now(); });
    launch.once('error', () => { launchClosed = true; launchCode = null; });
    const launchExit = waitForExit(launch);
    const inicio = Date.now();
    let bytesPrevios = -1;
    let healthy = false;
    // Sin plazo fijo: la primera descarga puede tardar horas. Solo se corta si nada avanza en 20 min (o a las 24 h).
    while (!closing && Date.now() - inicio < TOPE_MS) {
      const inicioConsulta = Date.now();
      if (launch.exitCode !== null || launch.signalCode !== null) { launchClosed = true; launchCode = launch.exitCode; }
      if (launchClosed && launchCode !== 0) throw new Error(`Strata launch terminó con código ${launchCode ?? 'desconocido'}.`);
      const health = await fetch(`http://127.0.0.1:${p}/health`, { signal: AbortSignal.timeout(5000) }).catch(() => null);
      if (launch.exitCode !== null || launch.signalCode !== null) { launchClosed = true; launchCode = launch.exitCode; }
      if (launchClosed && launchCode !== 0) throw new Error(`Strata launch terminó con código ${launchCode ?? 'desconocido'}.`);
      if (health?.status === 200) { healthy = true; break; }
      const bytes = bytesDe(carpeta, true) + bytesDe(carpetaParcial(), true);
      if (bytes !== bytesPrevios) { bytesPrevios = bytes; ultimoAvance = Date.now(); }
      if (Date.now() - ultimoAvance >= SIN_AVANCE_MS) throw new Error('La descarga no avanza desde hace 20 minutos.');
      const pause = new Promise<void>(resolve => setTimeout(resolve, Math.max(0, 5000 - (Date.now() - inicioConsulta))));
      if (launchClosed) await pause;
      else await Promise.race([pause, launchExit.then(() => {})]);
    }
    if (closing) return;
    if (!healthy) throw new Error('Strata no cargó el modelo en 24 horas.');
    const base = baseUrlStrata(p);
    const response = await fetch(`${base}/models`, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(5000) }); if (!response.ok) throw new Error('Strata no devolvió los modelos.');
    const data = await response.json() as { data?: { id: string }[] }; modelId = data.data?.[0]?.id ?? null; if (!modelId) throw new Error('Strata no publicó un modelo.');
    const db = getDb(); const scope = endpointScopeForBaseUrl(base);
    const anteriores = db.prepare("SELECT id, model_id FROM models WHERE platform = 'custom' AND endpoint_scope = ?").all(scope) as { id: number; model_id: string }[];
    const registered = registerCustomModels(db, base, secret, LABEL, undefined, [{ modelId, displayName: modelId }]).registered;
    const puntajes = puntajesModeloLocal(modelId);
    if (puntajes) for (const item of registered) if (item.created) db.prepare('UPDATE models SET size_label = ?, intelligence_rank = ?, speed_rank = ? WHERE id = ?').run(puntajes.sizeLabel, puntajes.intelligenceRank, puntajes.speedRank, item.modelDbId);
    const borrarFallback = db.prepare('DELETE FROM fallback_config WHERE model_db_id = ?'); const borrarPerfil = db.prepare('DELETE FROM profile_models WHERE model_db_id = ?'); const borrar = db.prepare('DELETE FROM models WHERE id = ?');
    for (const prev of anteriores) if (prev.model_id !== modelId) { recordCustomModelTombstone(db, scope, prev.model_id); borrarFallback.run(prev.id); borrarPerfil.run(prev.id); borrar.run(prev.id); }
    if (enRouter()) resumeModels(); else pauseModels();
    currentPackage = selected; currentFamily = familia; state = 'encendido';
    const listo = `${familia}:${selected}`;
    if (!descargados().includes(listo)) setSetting(DESCARGADOS, JSON.stringify([...descargados(), listo]));
  } catch (e) {
    // No dejar una descarga huérfana llenando el disco después de marcar el error.
    if (child && child.exitCode === null && child.signalCode === null) child.kill();
    error = safeError([e instanceof Error ? e.message : String(e), task?.registro.slice(-20).join('\n')].filter(Boolean).join('\n')); state = 'error'; log(error);
  } finally { task = null; enCurso = null; } })();
}
// Al arrancar el router: si Strata ya está sirviendo en su puerto (lo encendió un router anterior que se reinició),
// adoptarlo como encendido en vez de mostrarlo apagado. Toma el modelo publicado y el tamaño elegido en los ajustes.
export async function adoptarStrataEnCurso(): Promise<boolean> {
  if (state !== 'apagado' || task || !supported() || !installReady()) return false;
  const p = port(); const base = baseUrlStrata(p);
  try {
    const health = await fetch(`http://127.0.0.1:${p}/health`, { signal: AbortSignal.timeout(3000) });
    if (health.status !== 200) return false;
    const response = await fetch(`${base}/models`, { headers: { Authorization: `Bearer ${key()}` }, signal: AbortSignal.timeout(5000) });
    if (!response.ok) return false;
    const data = await response.json() as { data?: { id: string }[] };
    const id = data.data?.[0]?.id; if (!id) return false;
    if (state !== 'apagado' || task) return false;
    const { ajustes } = await getEstadoStrata();
    modelId = id; currentFamily = ajustes.modelo; currentPackage = ajustes.paquete; error = null;
    state = 'encendido'; startedByLabcron = true;
    if (enRouter()) resumeModels(); else pauseModels();
    return true;
  } catch { return false; }
}
export async function apagarStrata(): Promise<void> {
  if (state === 'apagado') return;
  closing = true;
  try {
    if (child && child.exitCode === null && child.signalCode === null) { child.kill(); await waitForExit(child); }
    const stop = runStrata(['launch', '--stop'], key());
    stop.once('error', () => {});
    await waitForExit(stop);
    pauseModels(); state = 'apagado'; modelId = null; currentPackage = null; currentFamily = null; error = null;
  } finally { child = undefined; closing = false; }
}
// Consulta el actualizador firmado de Strata y resume lo que hay para bajar. No aplica nada.
export async function revisarActualizacionesStrata(): Promise<ActualizacionesStrata> {
  if (!installReady()) throw new Error('Strata no está instalado.');
  const salida = await new Promise<string>((resolve, reject) => {
    execFile(pythonExe(), [strataScript(), 'update', '--check', '--output', 'json'], { timeout: 120_000, windowsHide: true, env: pythonEnv() }, (err, stdout) => {
      if (err) reject(err);
      else resolve(String(stdout));
    });
  });
  let datos: { ok?: unknown; control?: unknown; engine?: unknown; shape_engines?: unknown };
  try { datos = JSON.parse(salida) as typeof datos; }
  catch { throw new Error('Strata devolvió una respuesta ilegible.'); }
  if (!datos || datos.ok !== true) throw new Error('Strata no pudo consultar las actualizaciones.');
  const componentes: ActualizacionesStrata['componentes'] = [];
  const agregar = (id: string, nombre: string, item: unknown) => {
    const valor = (item ?? {}) as { installed?: unknown; offered?: unknown; status?: unknown; download_bytes?: unknown };
    const estado = valor.status === 'current' ? 'al-dia' : valor.status === 'available' ? 'disponible' : 'otro';
    componentes.push({
      id, nombre,
      instalado: typeof valor.installed === 'string' ? valor.installed : null,
      disponible: typeof valor.offered === 'string' ? valor.offered : null,
      estado,
      descargaBytes: typeof valor.download_bytes === 'number' ? valor.download_bytes : 0,
    });
  };
  agregar('control', 'Strata', datos.control);
  if (Array.isArray(datos.shape_engines)) {
    for (const item of datos.shape_engines as { shape?: unknown }[]) agregar(String(item.shape), `Motor ${String(item.shape)}`, item);
  }
  const engine = datos.engine as { status?: unknown } | undefined;
  if (engine && engine.status !== 'not-used') agregar('engine', 'Motor', engine);
  const descargaBytes = componentes.filter(c => c.estado === 'disponible').reduce((total, c) => total + c.descargaBytes, 0);
  actualizaciones = { revisado: new Date().toISOString(), hayActualizacion: componentes.some(c => c.estado === 'disponible'), descargaBytes, componentes };
  return actualizaciones;
}
// Aplica las actualizaciones sin tocar la app de escritorio (`--app` no se pasa). Apaga Strata si estaba encendido y,
// si el update termina bien, lo vuelve a encender.
export function actualizarStrata(): void {
  if (task) throw new Error('Ya hay una tarea en curso.');
  const estabaEncendido = state === 'encendido';
  task = { tipo: 'actualizar', registro: [] };
  void (async () => {
    try {
      if (estabaEncendido) await apagarStrata();
      await new Promise<void>((resolve, reject) => {
        const update = runStrata(['update', '--yes', '--stop-model', '--output', 'jsonl']);
        const tope = setTimeout(() => { update.kill(); reject(new Error('La actualización de Strata tardó demasiado.')); }, 30 * 60_000);
        tope.unref();
        const salida = (d: unknown) => log(String(d).trim());
        update.stdout?.on('data', salida); update.stderr?.on('data', salida);
        update.once('error', e => { clearTimeout(tope); reject(e); });
        update.once('close', code => { clearTimeout(tope); if (code === 0) resolve(); else reject(new Error(`La actualización de Strata terminó con código ${code}.`)); });
      });
      // Lo revisado antes ya no vale: se vuelve a consultar (sin esperar) para que el panel muestre «al día».
      actualizaciones = null;
      void revisarActualizacionesStrata().catch(() => {});
      if (estabaEncendido) { task = null; await encenderStrata(); return; }
    } catch (e) {
      error = safeError([e instanceof Error ? e.message : String(e), task?.registro.slice(-20).join('\n')].filter(Boolean).join('\n'));
      log(error);
    } finally {
      if (task?.tipo === 'actualizar') task = null;
    }
  })();
}
// Revisión diaria: 2 min después del arranque y cada 24 h. Solo consulta (nunca aplica) y se ignora si hay una tarea.
export function iniciarRevisionDiariaStrata(): void {
  for (const timer of timersRevision) clearTimeout(timer);
  timersRevision = [];
  const correr = () => {
    if (!installReady() || task) return;
    void revisarActualizacionesStrata().catch(e => console.warn('No se pudieron consultar las actualizaciones de Strata.', e));
  };
  const primera = setTimeout(correr, 2 * 60_000); primera.unref(); timersRevision.push(primera);
  const intervalo = setInterval(correr, 24 * 60 * 60_000); intervalo.unref(); timersRevision.push(intervalo);
}
export async function actualizarAjustesStrata(c: { enRouter?: boolean; puerto?: number; modelo?: string; paquete?: Paquete; carpeta?: string | null; razonamiento?: RazonamientoStrata }): Promise<EstadoStrata> {
  const running = strataActivo();
  const actual = (await getEstadoStrata()).ajustes;
  if (c.modelo !== undefined && !modelosStrata.some(m => m.id === c.modelo)) throw new Error('Strata no tiene ese modelo.');
  if (running && c.modelo !== undefined && c.modelo !== actual.modelo) throw new Error('Apaga Strata para cambiar de modelo.');
  if (running && ((c.puerto !== undefined && c.puerto !== port()) || (c.paquete !== undefined && c.paquete !== actual.paquete))) throw new Error('Apaga Strata para cambiar de paquete o de puerto.');
  // Otro modelo: el tamaño vuelve al recomendado de ese modelo (salvo que se pida uno en la misma llamada).
  if (c.modelo !== undefined && c.modelo !== actual.modelo) { setSetting(MODELO, c.modelo); setSetting(PACKAGE, ''); }
  if (c.paquete !== undefined && !(await getEstadoStrata()).paquetes.some(p => p.id === c.paquete)) throw new Error('Ese tamaño no es de este modelo.');
  const carpetaActual = getSetting(CARPETA) || null;
  if (running && c.carpeta !== undefined && (c.carpeta === null ? carpetaActual !== null : carpetaActual === null || !misma(c.carpeta, carpetaActual))) throw new Error('Apaga Strata para cambiar de carpeta.');
  if (c.enRouter !== undefined) {
    setSetting(EN_ROUTER, c.enRouter ? '1' : '0');
    // Encendido: el router empieza o deja de usar el modelo al momento. Apagado ya está pausado.
    if (state === 'encendido') { if (c.enRouter) resumeModels(); else pauseModels(); }
  }
  if (c.puerto !== undefined) setSetting(PORT, String(c.puerto));
  if (c.paquete !== undefined) setSetting(PACKAGE, c.paquete);
  if (c.carpeta !== undefined) { if (c.carpeta === null) setSetting(CARPETA, ''); else setSetting(CARPETA, path.win32.normalize(c.carpeta)); }
  const { razonamiento } = c;
  if (razonamiento !== undefined) {
    setSetting(RAZONAMIENTO, razonamiento);
    try {
      const home = os.homedir();
      const agentes = leerPrioridad(home);
      guardarPrioridad(home, agentes.map(a => a.id === 'local' ? { ...a, razonamiento } : a), true);
    } catch (error) {
      console.warn('No se pudo actualizar el razonamiento de Strata en la configuración del orquestador.', error);
    }
  }
  return getEstadoStrata();
}
export function cerrarStrata(): void { closing = true; if (!startedByLabcron) return; const proc = runStrata(['launch', '--stop'], key()); proc.unref(); }
