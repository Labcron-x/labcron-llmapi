// Plan de la actualización (qué cambia antes de actualizar) y recibos (cómo salió). Solo lee: git con execFile, sin
// shell y con argumentos fijos.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export type Cambio = { hash: string; titulo: string };
export type PlanRepo = {
  id: string;
  total: number;
  cambios: Cambio[];
  recompila: boolean;
  dependencias: boolean;
  migraciones: boolean;
};
export const RESULTADOS = ['en_curso', 'correcta', 'revertida', 'fallida', 'interrumpida'] as const;
export type Recibo = {
  inicio: string | null;
  fin: string | null;
  resultado: (typeof RESULTADOS)[number];
  etapa: string | null;
  motivo: string | null;
  desde: string | null;
  hasta: string | null;
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOPE_MS = 15_000;
const MAX_CAMBIOS = 15;
const MAX_RECIBOS = 10;
const CORTADA_MS = 45 * 60 * 1000;

// server/dist/lib (o server/src/lib) → raíz del repo del router.
export const raizRouter = () => process.env.LABCRON_LLM_DIR || path.resolve(__dirname, '../../..');

function git(dir: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', ['-C', dir, ...args], { timeout: TOPE_MS, windowsHide: true }, (err, stdout) => {
      if (err) reject(err);
      else resolve(String(stdout).trim());
    });
  });
}

export function clasificarArchivos(archivos: string[]): Pick<PlanRepo, 'recompila' | 'dependencias' | 'migraciones'> {
  return {
    recompila: archivos.some(a => !a.startsWith('docs/') && !/\.md$/i.test(a)),
    dependencias: archivos.some(a => /(^|\/)package(-lock)?\.json$/.test(a)),
    migraciones: archivos.some(a => a.startsWith('server/src/db/migrations/')),
  };
}

export async function planRepo(id: string, dir: string, { buscar = true } = {}): Promise<PlanRepo | undefined> {
  if (!fs.existsSync(path.join(dir, '.git'))) return undefined;
  try {
    if (buscar) await git(dir, ['fetch', '-q']).catch(() => undefined);
    const log = await git(dir, ['log', '--no-merges', '--format=%h%x09%s', 'HEAD..@{u}']);
    const lineas = log ? log.split('\n') : [];
    const archivos = (await git(dir, ['diff', '--name-only', 'HEAD...@{u}'])).split('\n').filter(Boolean);
    return {
      id,
      total: lineas.length,
      cambios: lineas.slice(0, MAX_CAMBIOS).map(linea => {
        const [hash = '', ...titulo] = linea.split('\t');
        return { hash, titulo: titulo.join('\t') };
      }),
      ...clasificarArchivos(archivos),
    };
  } catch {
    return undefined;
  }
}

export async function planActualizacion(home: string): Promise<PlanRepo[]> {
  const planes = await Promise.all([
    planRepo('router', raizRouter()),
    planRepo('skill-orquestador', path.join(home, '.claude', 'skills', 'orquestar-agentes')),
  ]);
  return planes.filter((plan): plan is PlanRepo => plan !== undefined && plan.total > 0);
}

const texto = (valor: unknown) => (typeof valor === 'string' && valor ? valor : null);

// Últimos recibos, del más nuevo al más viejo. Uno «en curso» de hace más de 45 min se cortó.
export function leerRecibos(dir = raizRouter(), ahora = Date.now()): Recibo[] {
  const carpeta = path.join(dir, '.labcron-recibos');
  let nombres: string[];
  try {
    nombres = fs.readdirSync(carpeta).filter(nombre => nombre.endsWith('.json')).sort().reverse();
  } catch {
    return [];
  }
  const recibos: Recibo[] = [];
  for (const nombre of nombres) {
    if (recibos.length >= MAX_RECIBOS) break;
    let json: Record<string, unknown>;
    try {
      json = JSON.parse(fs.readFileSync(path.join(carpeta, nombre), 'utf8'));
    } catch {
      continue;
    }
    const resultado = RESULTADOS.find(r => r === json?.resultado);
    if (!resultado) continue;
    const recibo: Recibo = {
      inicio: texto(json.inicio), fin: texto(json.fin), resultado,
      etapa: texto(json.etapa), motivo: texto(json.motivo), desde: texto(json.desde), hasta: texto(json.hasta),
    };
    const inicio = recibo.inicio ? Date.parse(recibo.inicio) : NaN;
    if (resultado === 'en_curso' && (!Number.isFinite(inicio) || ahora - inicio > CORTADA_MS)) {
      recibo.resultado = 'interrumpida';
      recibo.motivo = recibo.motivo ?? 'la actualización no terminó';
    }
    recibos.push(recibo);
  }
  return recibos;
}
