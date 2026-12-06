import { getDb } from '../db/index.js';
import type { Db } from '../db/types.js';
import type { Scheduler } from '../lib/scheduler.js';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

export interface CapacidadFuentes {
  propia: number | null;
  benchmarks: number | null;
  fiabilidad: number | null;
}

export interface CapacidadCalc {
  puntaje: number;
  nivel: 'potente' | 'equilibrado' | 'ligero' | null;
  estimado: boolean;
  fuentes: CapacidadFuentes;
}

interface BenchmarkModelo {
  patron: string;
  aa: number | null;
  arena: number | null;
  livebench: number | null;
}

interface BenchmarksFile {
  actualizado: string;
  fuentes: { aa: string; arena: string; livebench: string };
  modelos: BenchmarkModelo[];
}

const BENCHMARKS_PATH = join(dirname(fileURLToPath(import.meta.url)), '../data/benchmarks-modelos.json');

/**
 * Same rules as `normalizar` in server/scripts/actualizar-benchmarks.mjs (the
 * file's `patron` values come from it): keep both in sync.
 */
export function normalizarModelo(nombre: string): string {
  let n = String(nombre ?? '').toLowerCase();
  const slash = n.lastIndexOf('/');
  if (slash !== -1) n = n.slice(slash + 1);
  n = n.replace(/:(free|\d.*)$/, '');
  n = n.replace(/_+/g, '-').replace(/ +/g, '-');
  n = n.replace(/v?(\d+)p(\d+)/g, '$1.$2');
  const SUFIJOS = ['instruct', 'it', 'chat', 'versatile', 'latest', 'preview', 'exp', 'thinking', 'reasoning', 'v1'];
  let prev: string;
  do {
    prev = n;
    for (const s of SUFIJOS) {
      const suf = '-' + s;
      if (n.endsWith(suf) && n.length > suf.length) n = n.slice(0, -suf.length);
    }
    n = n.replace(/-\d{4}-\d{2}-\d{2}$/, '').replace(/-\d{8}$/, '').replace(/-\d{4}$/, '');
  } while (n !== prev);
  return n.replace(/^-+|-+$/g, '');
}

interface BenchmarkNormalizado { patron: string; valor: number }

/** Each source min-max normalised over the whole file, then averaged per model. */
function cargarBenchmarks(): BenchmarkNormalizado[] {
  let modelos: BenchmarkModelo[];
  try {
    const data = JSON.parse(readFileSync(BENCHMARKS_PATH, 'utf-8')) as BenchmarksFile;
    modelos = Array.isArray(data.modelos) ? data.modelos : [];
  } catch {
    return [];
  }
  const fuentes = ['aa', 'arena', 'livebench'] as const;
  const rangos = fuentes.map(f => {
    const vals = modelos.map(m => m[f]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    return vals.length ? { min: Math.min(...vals), max: Math.max(...vals) } : null;
  });
  const salida: BenchmarkNormalizado[] = [];
  for (const m of modelos) {
    if (typeof m.patron !== 'string' || !m.patron) continue;
    const partes: number[] = [];
    fuentes.forEach((f, i) => {
      const v = m[f], r = rangos[i];
      if (typeof v !== 'number' || !Number.isFinite(v) || !r) return;
      partes.push(r.max > r.min ? (v - r.min) / (r.max - r.min) : 1);
    });
    if (partes.length) salida.push({ patron: m.patron.toLowerCase(), valor: partes.reduce((s, v) => s + v, 0) / partes.length });
  }
  return salida;
}

/**
 * A provider is usable when it has at least one enabled key in a routable
 * status — the same gate the router's `selectKeyForModel` uses
 * (`enabled = 1 AND status IN ('healthy','unknown')`). One EXISTS per
 * platform, memoised per call.
 */
function platformConKeyActiva(db: Db, platform: string): boolean {
  const fila = db.prepare(`
    SELECT 1 AS hit FROM api_keys
    WHERE platform = ? AND enabled = 1 AND status IN ('healthy', 'unknown')
    LIMIT 1
  `).get(platform) as { hit: number } | undefined;
  return !!fila;
}

/** `patron` appears in `id` as whole '-'-separated pieces ("gpt-5" in "gpt-5-high", not in "gpt-50"). */
function contieneEnLimite(id: string, patron: string): boolean {
  for (let i = id.indexOf(patron); i !== -1; i = id.indexOf(patron, i + 1)) {
    const antes = i === 0 || id[i - 1] === '-';
    const fin = i + patron.length;
    if (antes && (fin === id.length || id[fin] === '-')) return true;
  }
  return false;
}

/** Exact normalised name first; otherwise the longest `patron` contained in it. */
async function benchmarkScore(modelId: string, benchmarks: BenchmarkNormalizado[]): Promise<number | null> {
  const id = normalizarModelo(modelId);
  if (!id) return null;
  let match: BenchmarkNormalizado | null = null;
  for (const b of benchmarks) {
    if (b.patron === id) return b.valor;
    if (contieneEnLimite(id, b.patron) && (!match || b.patron.length > match.patron.length)) match = b;
  }
  return match ? match.valor : null;
}

// Quota exhaustion is not unreliability: a model that hit its free-tier limit
// is benched by the router until the quota resets and then used again, so
// 429 / quota / rate-limit errors (and canceled requests) are left out of the
// score entirely. Only real failures count against the model.
const ES_ERROR_DE_CUOTA = `(
  error LIKE '%429%' OR LOWER(error) LIKE '%quota%' OR LOWER(error) LIKE '%rate limit%'
  OR LOWER(error) LIKE '%rate_limit%' OR LOWER(error) LIKE '%too many requests%'
  OR LOWER(error) LIKE '%cuota%'
)`;

async function fiabilidadScore(modelDbId: number): Promise<number | null> {
  const db = getDb();
  const hace7dias = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const fila = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS exitos,
      COALESCE(SUM(CASE WHEN status = 'error' AND NOT ${ES_ERROR_DE_CUOTA} THEN 1 ELSE 0 END), 0) AS fallidos
    FROM requests
    WHERE model_db_id = ? AND created_at >= ?
  `).get(modelDbId, hace7dias) as { exitos: number; fallidos: number } | undefined;

  if (!fila) return null;
  const peticiones = fila.exitos + fila.fallidos;
  if (peticiones === 0) return null;
  return (fila.exitos + 1) / (peticiones + 2);
}

async function propiaScore(modelDbId: number): Promise<number | null> {
  const db = getDb();
  try {
    const tabla = db.prepare(`
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'evaluaciones_modelos'
    `).get();
    if (!tabla) return null;

    const fila = db.prepare(`
      SELECT puntaje FROM evaluaciones_modelos
      WHERE model_db_id = ?
      ORDER BY fecha DESC
      LIMIT 1
    `).get(modelDbId) as { puntaje: number } | undefined;

    if (!fila || fila.puntaje === null || fila.puntaje === undefined) return null;
    return Math.min(1, Math.max(0, fila.puntaje));
  } catch {
    return null;
  }
}

/**
 * Fall back to the router's intelligence composite when no source is
 * available, normalised to [0,1] over the whole catalog so the number stays
 * on the same scale as the other parts.
 */
async function inteligenciaNormalizada(db: Db): Promise<Map<number, number>> {
  const rows = db.prepare(`
    SELECT m.id, m.size_label, m.intelligence_rank
    FROM models m
  `).all() as { id: number; size_label: string; intelligence_rank: number }[];

  const tierValue: Record<string, number> = { Frontier: 4, Large: 3, Medium: 2, Small: 1 };
  const composite = rows.map(r => {
    const tier = tierValue[r.size_label] ?? 0;
    // Mirror scoring.intelligenceComposite: tier dominates, sqrt-compressed rank.
    return { id: r.id, value: tier * 1000 - Math.sqrt(Math.max(1, r.intelligence_rank)) * 31 };
  });
  const values = composite.map(c => c.value);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 0;
  const span = max - min;

  const map = new Map<number, number>();
  for (const c of composite) {
    map.set(c.id, span <= 0 ? 1 : (c.value - min) / span);
  }
  return map;
}

/**
 * Full Default-capacity ranking: every model the Default profile names, with
 * its puntaje and (for the models that are actually routable) its tier-level
 * nivel. Pure read — no DB write, so it is safe to call from a GET.
 *
 * A model is *disponible* when the catalog row is enabled AND its provider has
 * a usable key; those lead the list ordered by puntaje (ties:
 * intelligence_rank asc, then id), the rest trail ordered by
 * intelligence_rank. Nivel (potente/equilibrado/ligero) is assigned by thirds
 * over the disponible list only; every non-disponible model gets `null`.
 */
export async function rankingCapacidadDefault(): Promise<{
  disponible: Map<number, boolean>;
  capacidad: Map<number, CapacidadCalc>;
}> {
  const db = getDb();
  const benchmarks = cargarBenchmarks();
  const inteligencia = await inteligenciaNormalizada(db);

  const defaultProfile = db.prepare(`
    SELECT id FROM profiles WHERE type = 'default'
  `).get() as { id: number } | undefined;
  if (!defaultProfile) return { disponible: new Map(), capacidad: new Map() };

  const filas = db.prepare(`
    SELECT pm.model_db_id, pm.enabled, m.platform, m.model_id, m.intelligence_rank, m.enabled AS catalog_enabled
    FROM profile_models pm
    JOIN models m ON m.id = pm.model_db_id
    WHERE pm.profile_id = ?
  `).all(defaultProfile.id) as Array<{
    model_db_id: number;
    enabled: number;
    platform: string;
    model_id: string;
    intelligence_rank: number;
    catalog_enabled: number;
  }>;

  const entradas = await Promise.all(filas.map(async (f) => {
    const [propia, benchmarks_, fiabilidad] = await Promise.all([
      propiaScore(f.model_db_id),
      benchmarkScore(f.model_id, benchmarks),
      fiabilidadScore(f.model_db_id),
    ]);

    const partes = [
      { valor: propia, peso: 0.5 },
      { valor: benchmarks_, peso: 0.3 },
      { valor: fiabilidad, peso: 0.2 },
    ].filter((p): p is { valor: number; peso: number } => p.valor !== null);

    let puntaje: number;
    let estimado = false;
    if (partes.length === 0) {
      puntaje = inteligencia.get(f.model_db_id) ?? 0.5;
      estimado = true;
    } else {
      const sumaPesos = partes.reduce((s, p) => s + p.peso, 0);
      puntaje = partes.reduce((s, p) => s + p.valor * p.peso, 0) / sumaPesos;
    }

    const disponible = f.catalog_enabled === 1 && platformConKeyActiva(db, f.platform);

    return {
      modelDbId: f.model_db_id,
      plataforma: f.platform,
      rankIntel: f.intelligence_rank,
      puntaje,
      estimado,
      disponible,
      fuentes: {
        propia: propia,
        benchmarks: benchmarks_ ?? null,
        fiabilidad: fiabilidad,
      },
    };
  }));

  const ordenados = [...entradas].sort((a, b) =>
    (Number(b.disponible) - Number(a.disponible))
    || (b.puntaje - a.puntaje)
    || (a.rankIntel - b.rankIntel)
    || (a.modelDbId - b.modelDbId));

  const disponibles = ordenados.filter(e => e.disponible);
  const tercero = Math.ceil(disponibles.length / 3);
  const dosTercios = Math.ceil(2 * disponibles.length / 3);

  const capacidad = new Map<number, CapacidadCalc>();
  for (const e of ordenados) {
    let nivel: CapacidadCalc['nivel'] = null;
    if (e.disponible) {
      const idx = disponibles.indexOf(e);
      nivel = idx < tercero ? 'potente' : (idx < dosTercios ? 'equilibrado' : 'ligero');
    }
    capacidad.set(e.modelDbId, {
      puntaje: e.puntaje,
      nivel,
      estimado: e.estimado,
      fuentes: e.fuentes,
    });
  }

  const mapaDisponible = new Map(entradas.map(e => [e.modelDbId, e.disponible]));
  return { disponible: mapaDisponible, capacidad };
}

/**
 * Rewrite the Default profile's `profile_models` priorities in descending
 * capacity order (disponibles first, then the rest by intelligence_rank),
 * preserving each row's `enabled` flag. A single transaction, like
 * `sortProfileModels`. Called on boot, every 6 h, and by T66 after an
 * evaluation.
 */
export async function ordenarDefaultPorCapacidad(): Promise<void> {
  const db = getDb();

  const defaultProfile = db.prepare(`
    SELECT id FROM profiles WHERE type = 'default'
  `).get() as { id: number } | undefined;
  if (!defaultProfile) return;

  const ranking = await rankingCapacidadDefault();
  const capacidad = ranking.capacidad;
  const disponible = ranking.disponible;

  const filas = db.prepare(`
    SELECT pm.model_db_id, pm.enabled, m.intelligence_rank
    FROM profile_models pm
    JOIN models m ON m.id = pm.model_db_id
    WHERE pm.profile_id = ?
  `).all(defaultProfile.id) as Array<{ model_db_id: number; enabled: number; intelligence_rank: number }>;

  // Disponibles lead (by puntaje, ties by intelligence_rank then id); the
  // non-disponible trail ordered by intelligence_rank. Each group is sorted on
  // its own so the two orderings never mix.
  const puntaje = (id: number) => capacidad.get(id)?.puntaje ?? 0;
  const disponibles = filas.filter(f => disponible.get(f.model_db_id)).sort(
    (a, b) =>
      (puntaje(b.model_db_id) - puntaje(a.model_db_id))
      || (a.intelligence_rank - b.intelligence_rank)
      || (a.model_db_id - b.model_db_id));
  const resto = filas.filter(f => !disponible.get(f.model_db_id)).sort(
    (a, b) => (a.intelligence_rank - b.intelligence_rank) || (a.model_db_id - b.model_db_id));

  const insert = db.prepare('INSERT INTO profile_models (profile_id, model_db_id, priority, enabled) VALUES (?, ?, ?, ?)');
  const transaction = db.transaction(() => {
    db.prepare('DELETE FROM profile_models WHERE profile_id = ?').run(defaultProfile.id);
    for (let i = 0; i < disponibles.length; i++) {
      const f = disponibles[i];
      insert.run(defaultProfile.id, f.model_db_id, i + 1, f.enabled === 1 ? 1 : 0);
    }
    for (let i = 0; i < resto.length; i++) {
      const f = resto[i];
      insert.run(defaultProfile.id, f.model_db_id, disponibles.length + i + 1, f.enabled === 1 ? 1 : 0);
    }
  });
  transaction();
}

let pendiente: ReturnType<typeof setTimeout> | null = null;

/**
 * Debounced re-sort for events that change what the install can route (a key
 * added, removed, enabled or disabled; a model entering the catalog). Bursts —
 * an import of 80 keys, a catalog sync — collapse into one pass 5 s later.
 */
export function programarOrdenDefault(): void {
  if (pendiente) clearTimeout(pendiente);
  pendiente = setTimeout(() => {
    pendiente = null;
    void ordenarDefaultPorCapacidad().catch((err) => {
      console.warn(`[capacity] re-sort after change failed: ${(err as Error)?.message ?? err}`);
    });
  }, 5_000);
  pendiente.unref?.();
}

/**
 * The 6-hourly recalculation the operator does not have to think about. The
 * interval is the only periodic trigger the task asks for besides boot and
 * T66's on-demand call, so keep it a single `scheduler.every`.
 */
export function startCapacityScheduler(scheduler: Scheduler): () => void {
  return scheduler.every(6 * 60 * 60 * 1000, () => {
    void ordenarDefaultPorCapacidad().catch((err) => {
      console.warn(`[capacity] periodic re-sort failed: ${(err as Error)?.message ?? err}`);
    });
  }, { name: 'default-capacity-sort' });
}
