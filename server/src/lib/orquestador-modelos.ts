// Modelos que ofrece cada CLI del orquestador y el MODELO_DEF de su script de la skill. No ejecuta los .sh:
// los lee como texto. Los CLI se lanzan con execFile sin shell y con argumentos fijos.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { IDS, type IdAgente } from './orquestador-prioridad.js';
import { alcanceMotorLocalEncendido, getModelosLocales } from '../services/motor-local.js';
import { strataActivo } from '../services/motor-strata.js';

export type ListaModelos = { modelos: string[]; razonamientos?: Record<string, string[]>; predeterminadoCli?: string; error?: string };

const TOPE_MS = 20_000;
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map<IdAgente, { en: number; valor: ListaModelos }>();

const MODELOS_STRATA = [
  'strata/auto',
  'strata/qwen4-35b-a3b-compact',
  'strata/qwen4-35b-a3b-balanced',
  'strata/qwen4-35b-a3b-ultra',
];

// Listas fijas: no dependen de un CLI instalado.
const FIJOS: Partial<Record<IdAgente, string[]>> = {
  codex: ['@low', '@medium', '@high', '@xhigh'],
  labcron: ['labcron/auto', 'labcron/auto:fast', 'labcron/auto:balanced', 'labcron/auto:smart', 'labcron/auto:reliable'],
  'gemini-cli': [],
};

const COMANDO: Partial<Record<IdAgente, string>> = { agy: 'agy', opencode: 'opencode' };
// Ejecutable nativo junto al .cmd de npm (prefijo global de npm en Windows).
const NATIVO: Partial<Record<IdAgente, string[]>> = { opencode: ['node_modules', 'opencode-ai', 'bin', 'opencode.exe'] };

export function esIdModelo(id: unknown): id is IdAgente {
  return IDS.some(permitido => permitido === id);
}

export function olvidarModelos(): void {
  cache.clear();
}

/** Valor por defecto del MODELO_DEF del agentes/<id>.sh de la skill, leído como texto. */
export function leerModeloPredeterminado(home: string, id: IdAgente): string | null {
  try {
    const archivo = path.join(home, '.claude', 'skills', 'orquestar-agentes', 'agentes', `${id}.sh`);
    const texto = fs.readFileSync(archivo, 'utf8');
    const valor = /^[ \t]*MODELO_DEF=\$\{[A-Za-z_]\w*:-([^}]*)\}/m.exec(texto)?.[1].trim();
    return valor || null;
  } catch { return null; }
}

function buscarCli(nombre: string): string | undefined {
  const extensiones = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : [''];
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue;
    for (const extension of extensiones) {
      const archivo = path.join(dir, nombre + extension);
      try { if (fs.statSync(archivo).isFile()) return archivo; } catch { /* Siguiente candidato. */ }
    }
  }
  return undefined;
}

function correr(archivo: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(archivo, args, { timeout: TOPE_MS, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout) => {
      if (error) reject(error);
      else resolve(String(stdout));
    });
  });
}

const SUFIJO_RAZONAMIENTO = /^(.*)-(minimal|low|medium|high|xhigh|max)$/;
const LINEA_MODELO_OPENCODE = /^[\w.-]+\/[\w.:@-]+$/;

/** agy imprime columnas (modelo, descripción); agrupa los esfuerzos por familia sin el sufijo final. */
export function parsearAgy(salida: string): { modelos: string[]; razonamientos: Record<string, string[]> } {
  const modelos: string[] = [];
  const razonamientos: Record<string, string[]> = {};
  for (const linea of salida.split(/\r?\n/)) {
    const limpia = linea.trim();
    if (!limpia || /fetching/i.test(limpia)) continue;
    const modelo = limpia.split(/\s+/)[0];
    if (!modelo) continue;
    modelos.push(modelo);
    const match = SUFIJO_RAZONAMIENTO.exec(modelo);
    if (match) (razonamientos[match[1]] ??= []).push(match[2]);
  }
  return { modelos, razonamientos };
}

/** `opencode models --verbose`: una línea `<proveedor>/<id>` y debajo su bloque JSON multilínea. */
export function parsearOpencodeVerbose(salida: string): { modelos: string[]; razonamientos: Record<string, string[]> } {
  const modelos: string[] = [];
  const razonamientos: Record<string, string[]> = {};
  let actual: string | undefined;
  let bloque: string[] = [];

  const cerrar = () => {
    if (actual === undefined) return;
    try {
      const json = JSON.parse(bloque.join('\n')) as { variants?: unknown };
      const variantes = json.variants;
      const claves = variantes && typeof variantes === 'object' ? Object.keys(variantes) : [];
      if (claves.length > 0) razonamientos[actual] = claves;
    } catch { /* JSON roto: el modelo queda sin razonamientos. */ }
  };

  for (const linea of salida.split(/\r?\n/)) {
    const modelo = linea.trim();
    if (LINEA_MODELO_OPENCODE.test(modelo)) {
      cerrar();
      actual = modelo;
      modelos.push(modelo);
      bloque = [];
    } else if (actual !== undefined) {
      bloque.push(linea);
    }
  }
  cerrar();
  return { modelos, razonamientos };
}

async function listarModelosLocal(): Promise<ListaModelos> {
  if (strataActivo()) return { modelos: ['local/auto', ...MODELOS_STRATA] };
  let instalados: string[] = [];
  let error: string | undefined;
  try {
    instalados = (await getModelosLocales())
      .filter(m => m.estado === 'descargado' || m.estado === 'cargado')
      .map(m => `llamacpp/${m.id}`);
  } catch (err) {
    error = err instanceof Error && err.message ? err.message : 'No se pudieron listar los modelos de llama.cpp.';
  }
  const modelos = alcanceMotorLocalEncendido() !== null
    ? ['local/auto', ...instalados]
    : ['local/auto', ...MODELOS_STRATA, ...instalados];
  return error ? { modelos, error } : { modelos };
}

function leerConfigToml(home: string): string | null {
  try {
    return fs.readFileSync(path.join(home, '.codex', 'config.toml'), 'utf8');
  } catch {
    return null;
  }
}

function leerModelsCache(home: string): { modelos: string[]; razonamientos: Record<string, string[]>; error?: string } | null {
  try {
    const cachePath = path.join(home, '.codex', 'models_cache.json');
    const texto = fs.readFileSync(cachePath, 'utf8');
    const datos = JSON.parse(texto) as { models: Array<{ slug: string; visibility: string; supported_reasoning_levels?: Array<{ effort: string }> }> };
    const modelos: string[] = [];
    const razonamientos: Record<string, string[]> = {};
    for (const m of datos.models) {
      if (m.visibility === 'list') {
        modelos.push(m.slug);
        if (m.supported_reasoning_levels) {
          razonamientos[m.slug] = m.supported_reasoning_levels.map(r => r.effort);
        }
      }
    }
    return { modelos, razonamientos };
  } catch {
    return null;
  }
}

function leerModeloPredeterminadoCodex(configToml: string | null): string | null {
  if (!configToml) return null;
  for (const linea of configToml.split(/\r?\n/)) {
    // Solo el model de nivel superior: el de una sección ([profiles.x], …) es de otro perfil.
    if (/^[ \t]*\[/.test(linea)) break;
    const match = /^[ \t]*model[ \t]*=[ \t]*"([^"]*)"/.exec(linea);
    if (match) return match[1].trim();
  }
  return null;
}

async function listarModelosCodex(home: string): Promise<ListaModelos> {
  const configToml = leerConfigToml(home);
  const cache = leerModelsCache(home);
  if (!cache) {
    const predeterminadoCli = leerModeloPredeterminadoCodex(configToml) ?? undefined;
    return { modelos: [], razonamientos: {}, error: 'No se encontró ~/.codex/models_cache.json.', ...(predeterminadoCli && { predeterminadoCli }) };
  }
  return {
    modelos: cache.modelos,
    razonamientos: cache.razonamientos,
    predeterminadoCli: leerModeloPredeterminadoCodex(configToml) ?? undefined,
  };
}

/** Lista fija de labcron; si opencode responde, añade sus razonamientos. Nunca falla por opencode. */
async function listarModelosLabcron(fijos: string[]): Promise<ListaModelos> {
  const archivo = buscarCli('opencode');
  if (!archivo) return { modelos: fijos };
  const nativo = NATIVO.opencode && path.join(path.dirname(archivo), ...NATIVO.opencode!);
  const ejecutable = /\.(cmd|bat)$/i.test(archivo) && nativo && fs.existsSync(nativo) ? nativo : archivo;
  if (/\.(cmd|bat)$/i.test(ejecutable)) return { modelos: fijos };
  try {
    const { razonamientos } = parsearOpencodeVerbose(await correr(ejecutable, ['models', 'labcron', '--verbose']));
    return Object.keys(razonamientos).length > 0 ? { modelos: fijos, razonamientos } : { modelos: fijos };
  } catch {
    return { modelos: fijos };
  }
}

export async function listarModelos(id: IdAgente): Promise<ListaModelos> {
  if (id === 'local') return listarModelosLocal();

  const guardado = cache.get(id);
  if (guardado && Date.now() - guardado.en < CACHE_MS) return guardado.valor;

  if (id === 'labcron') {
    const valor = await listarModelosLabcron(FIJOS.labcron!);
    cache.set(id, { en: Date.now(), valor });
    return valor;
  }

  const fijos = FIJOS[id];
  if (fijos) {
    const valor: ListaModelos = id === 'codex' ? await listarModelosCodex(os.homedir()) : { modelos: fijos };
    cache.set(id, { en: Date.now(), valor });
    return valor;
  }

  const comando = COMANDO[id];
  // gemini-cli no lista modelos: el panel deja escribirlo.
  if (!comando) {
    const valor: ListaModelos = { modelos: [] };
    cache.set(id, { en: Date.now(), valor });
    return valor;
  }

  let archivo = buscarCli(comando);
  if (!archivo) {
    const valor: ListaModelos = { modelos: [], error: `No se encontró ${comando} en el PATH.` };
    cache.set(id, { en: Date.now(), valor });
    return valor;
  }
  // Los .cmd/.bat de npm no se pueden lanzar sin shell (igual que en actualizaciones.ts); opencode-ai trae
  // además su ejecutable nativo dentro del paquete, que sí se lanza directo.
  const nativo = NATIVO[id] && path.join(path.dirname(archivo), ...NATIVO[id]!);
  if (/\.(cmd|bat)$/i.test(archivo) && nativo && fs.existsSync(nativo)) archivo = nativo;
  if (/\.(cmd|bat)$/i.test(archivo)) {
    const valor: ListaModelos = { modelos: [], error: `${comando} es un .cmd y no se puede ejecutar sin shell.` };
    cache.set(id, { en: Date.now(), valor });
    return valor;
  }

  try {
    const { modelos, razonamientos } = id === 'agy'
      ? parsearAgy(await correr(archivo, ['models']))
      : parsearOpencodeVerbose(await correr(archivo, ['models', '--verbose']));
    const valor: ListaModelos = { modelos, razonamientos };
    cache.set(id, { en: Date.now(), valor });
    return valor;
  } catch {
    const valor: ListaModelos = { modelos: [], error: `No se pudo ejecutar ${comando} models.` };
    cache.set(id, { en: Date.now(), valor });
    return valor;
  }
}
