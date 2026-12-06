// T66 — the "own test" (50 % of the Default capacity score, T64).
//
// Asks every activated Default model 24 real-use questions (24 in
// data/evaluacion-propia.json), and grades each answer blindly with the
// strongest available model that is not the one being scored. A judge verdict
// that does not parse is retried once, then the question is discarded; a model
// with fewer than 12 graded questions is not stored. The stored puntaje is
// (mean of 0-10 grades) / 10, written to evaluaciones_modelos, and the Default
// chain is re-sorted by capacity afterwards.
//
// Runs one pass at a time; the progress lives in memory, not on disk.
import { getDb } from '../db/index.js';
import type { Db } from '../db/types.js';
import type { ChatMessage } from '@freellmapi/shared/types.js';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { routePinnedModel, failureAttributionFor } from './router.js';
import { rankingCapacidadDefault, ordenarDefaultPorCapacidad } from './capacidad-modelos.js';
import { withKeyProxy } from '../lib/proxy.js';
import { contentToString } from '../lib/content.js';
import type { ProviderHttpError } from '../providers/base.js';
import { logRequest } from '../lib/request-log.js';
import { sanitizeProviderErrorMessage } from '../lib/error-redaction.js';
import { recordRequest, recordTokens } from './ratelimit.js';

export interface Pregunta {
  id: string;
  categoria: 'codigo' | 'espanol' | 'razonamiento' | 'resumen';
  pregunta: string;
  criterio: string;
}

export interface PreguntaDetalle {
  id: string;
  categoria: Pregunta['categoria'];
  nota: number | null;
}

export interface DetalleEvaluacion {
  porPregunta: PreguntaDetalle[];
  porCategoria: Record<string, number | null>;
  calificadas: number;
  total: number;
  juezModelDbId: number | null;
  puntaje: number;
}

const DATA_PATH = join(dirname(fileURLToPath(import.meta.url)), '../data/evaluacion-propia.json');

// Fixed by the task contract.
const MAX_ANSWER_TOKENS = 800;
const JUDGE_MAX_TOKENS = 200;
const CALL_TIMEOUT_MS = 60_000;
const MIN_PREGUNTAS = 12;
const RECIEN_EVALUADO_MS = 7 * 24 * 60 * 60 * 1000;
const PARALELISMO = 2;
const MAX_INTENTOS_429 = 3;
const PAUSA_429_DEFECTO_MS = 5_000;
const PAUSA_429_MAX_MS = 60_000;

export function cargarPreguntas(): Pregunta[] {
  try {
    const raw = JSON.parse(readFileSync(DATA_PATH, 'utf-8')) as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter((p): p is Pregunta =>
      typeof p === 'object' && p !== null
      && typeof (p as Pregunta).id === 'string'
      && typeof (p as Pregunta).pregunta === 'string'
      && typeof (p as Pregunta).criterio === 'string'
      && typeof (p as Pregunta).categoria === 'string');
  } catch {
    return [];
  }
}

function estimarTokens(texto: string, maxTokens: number): number {
  return Math.ceil(texto.length / 4) + maxTokens;
}

function clampNota(v: number): number {
  return Math.min(10, Math.max(0, Math.round(v)));
}

// ── The "direct" provider call, the same concrete-model path the router uses ──
// routePinnedModel hard-pins ONE model (no substitution), picks a usable key,
// and returns the provider + decrypted credential. We call it straight through
// the key's proxy, exactly as the non-streaming inbound path does.

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function llamarModeloDirecto(db: Db, modelDbId: number, mensajes: ChatMessage[], maxTokens: number): Promise<string | null> {
  const estimado = estimarTokens(mensajes.map(m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content)).join('\n'), maxTokens);
  for (let intento = 0; intento < MAX_INTENTOS_429; intento++) {
    const route = routePinnedModel(modelDbId, estimado);
    if (!route) return null; // no valid key → not routable
    const inicio = Date.now();
    try {
      const res = await withKeyProxy(route.proxyUrl, () => route.provider.chatCompletion(
        route.apiKey, mensajes, route.modelId, { max_tokens: maxTokens, timeoutMs: CALL_TIMEOUT_MS },
      ));
      // Count the call against the key's quotas exactly like the model test does,
      // so an evaluation pass cannot silently overspend a free tier.
      const entrada = res.usage?.prompt_tokens ?? Math.ceil(estimado - maxTokens);
      const salida = res.usage?.completion_tokens ?? 0;
      recordRequest(route.platform, route.modelId, route.keyId);
      recordTokens(route.platform, route.modelId, route.keyId, res.usage?.total_tokens ?? entrada + salida);
      logRequest(route.platform, route.modelId, route.keyId, 'success', entrada, salida,
        Date.now() - inicio, null, null, route.modelId, null, 'evaluacion');
      return contentToString(res.choices?.[0]?.message?.content ?? '');
    } catch (err) {
      const e = err as ProviderHttpError;
      const mensaje = sanitizeProviderErrorMessage(err instanceof Error ? err.message : String(err));
      logRequest(route.platform, route.modelId, route.keyId, 'error', 0, 0,
        Date.now() - inicio, mensaje, null, route.modelId, null, 'evaluacion', failureAttributionFor(err));
      if (e?.status === 429 && intento < MAX_INTENTOS_429 - 1) {
        // Respect a stated Retry-After, bounded so a hostile header cannot stall
        // the whole pass.
        const pausa = Math.min(e.retryAfterMs ?? PAUSA_429_DEFECTO_MS, PAUSA_429_MAX_MS);
        await sleep(pausa);
        continue;
      }
      return null; // transport / non-429 error → treat this question as failed.
    } finally {
      route.release?.();
    }
  }
  return null;
}

// ── The judge prompt: question + criterion + answer, never the model name ──

export function promptJuez(pregunta: Pregunta, respuesta: string): string {
  return [
    'Eres un juez que califica la calidad de una respuesta. Devuelve SOLO un objeto JSON válido, de la forma {"nota": N}, donde N es un entero del 0 al 10.',
    '',
    'PREGUNTA:',
    pregunta.pregunta,
    '',
    'CRITERIO (qué debe tener una buena respuesta):',
    pregunta.criterio,
    '',
    'RESPUESTA A CALIFICAR:',
    respuesta,
    '',
    'Devuelve únicamente {"nota": N}.',
  ].join('\n');
}

/** Parse the judge verdict. Accepts a bare JSON object or JSON embedded in prose.
 *  Returns a clamped 0-10 integer, or null when it cannot be read. */
export function parsearNota(texto: string): number | null {
  const leer = (s: string): number | null => {
    try {
      const obj = JSON.parse(s) as { nota?: unknown };
      const n = obj.nota;
      if (typeof n === 'number' && Number.isFinite(n)) return clampNota(n);
      if (typeof n === 'string' && /^-?\d+(\.\d+)?$/.test(n.trim())) return clampNota(Number(n.trim()));
    } catch {
      // Not JSON by itself; try the first embedded object.
    }
    const match = texto.match(/\{[^{}]*\}/);
    if (match) {
      try {
        const obj = JSON.parse(match[0]) as { nota?: unknown };
        const n = obj.nota;
        if (typeof n === 'number' && Number.isFinite(n)) return clampNota(n);
        if (typeof n === 'string' && /^-?\d+(\.\d+)?$/.test(n.trim())) return clampNota(Number(n.trim()));
      } catch {
        // unparseable → the caller discards the question.
      }
    }
    return null;
  };
  return leer(texto);
}

// ── Candidate + judge selection ──────────────────────────────────────────────

function modelosActivadosDefault(db: Db): { dbId: number; displayName: string }[] {
  const perfil = db.prepare("SELECT id FROM profiles WHERE type = 'default'").get() as { id: number } | undefined;
  if (!perfil) return [];
  return db.prepare(`
    SELECT m.id AS dbId, m.display_name AS displayName
    FROM profile_models pm
    JOIN models m ON m.id = pm.model_db_id
    WHERE pm.profile_id = ? AND pm.enabled = 1 AND m.enabled = 1
    ORDER BY m.id ASC
  `).all(perfil.id) as { dbId: number; displayName: string }[];
}

/** The strongest available model that is not `evaluadoDbId`, by current
 *  capacity score. The blind judge: it grades without ever being the target. */
export function elegirJuez(
  disponible: Map<number, boolean>,
  capacidad: Map<number, { puntaje: number }>,
  evaluadoDbId: number,
): number | null {
  let mejor: number | null = null;
  let mejorP = -Infinity;
  for (const [dbId, disp] of disponible) {
    if (dbId === evaluadoDbId || !disp) continue;
    const p = capacidad.get(dbId)?.puntaje ?? 0;
    if (p > mejorP || mejor === null) { mejor = dbId; mejorP = p; }
  }
  return mejor;
}

function evaluadoReciente(db: Db, modelDbId: number, ahoraMs: number): boolean {
  const fila = db.prepare(
    'SELECT fecha FROM evaluaciones_modelos WHERE model_db_id = ?',
  ).get(modelDbId) as { fecha: string } | undefined;
  if (!fila) return false;
  const t = Date.parse(fila.fecha);
  return Number.isFinite(t) && ahoraMs - t < RECIEN_EVALUADO_MS;
}

// ── Progress state (in-memory only) ──────────────────────────────────────────

export interface EstadoEvaluacion {
  corriendo: boolean;
  total: number;
  hechos: number;
  actual: string | null;
  errores: string[];
  ultima: string | null;
}

const estadoInicial = (): EstadoEvaluacion => ({
  corriendo: false,
  total: 0,
  hechos: 0,
  actual: null,
  errores: [],
  ultima: null,
});

let estado: EstadoEvaluacion = estadoInicial();
let inFlight: Promise<unknown> | null = null;

export function obtenerEstadoEvaluacion(): EstadoEvaluacion {
  return {
    ...estado,
    // Only surface the in-flight model while a pass is actually running.
    actual: estado.corriendo ? estado.actual : null,
  };
}

export function iniciarEvaluacion(forzar: boolean): boolean {
  if (inFlight) return false;
  estado.corriendo = true;
  inFlight = correrEvaluacion(forzar).catch((err) => {
    console.warn(`[evaluacion] pass failed: ${(err as Error)?.message ?? err}`);
  }).finally(() => { estado.corriendo = false; estado.actual = null; inFlight = null; });
  return true;
}

/** Test seam: drop all in-memory evaluation state between tests. */
export function resetarEvaluacion(): void {
  estado = estadoInicial();
  inFlight = null;
}

function procesarEnParalelo<T>(items: T[], concurrencia: number, worker: (item: T) => Promise<void>): Promise<void> {
  let indice = 0;
  async function siguiente(): Promise<void> {
    const i = indice++;
    if (i >= items.length) return;
    await worker(items[i]);
    await siguiente();
  }
  const trabajadores = Array.from({ length: Math.min(concurrencia, items.length) }, () => siguiente());
  return Promise.all(trabajadores).then(() => undefined);
}

// ── Dependency seams: tests replace the provider calls ───────────────────────

export interface EvaluationDeps {
  /** Direct answer of one question by the evaluated model (no fallback). */
  responder?: (modelDbId: number, pregunta: Pregunta, db: Db) => Promise<string | null>;
  /** Raw verdict text of the judge for one (question, answer) pair. */
  juzgar?: (judgeDbId: number, pregunta: Pregunta, respuesta: string, db: Db) => Promise<string>;
  /** Override the clock for "recent" skip + the stored fecha. */
  now?: () => number;
  /** Override the question set. */
  preguntas?: Pregunta[];
  /** Override the post-pass re-sort. */
  ordenar?: () => Promise<void>;
}

function responderDefault(db: Db, modelDbId: number, pregunta: Pregunta): Promise<string | null> {
  return llamarModeloDirecto(db, modelDbId, [{ role: 'user', content: pregunta.pregunta }], MAX_ANSWER_TOKENS);
}

function juzgarDefault(db: Db, judgeDbId: number, pregunta: Pregunta, respuesta: string): Promise<string> {
  const prompt = promptJuez(pregunta, respuesta);
  return llamarModeloDirecto(db, judgeDbId, [{ role: 'user', content: prompt }], JUDGE_MAX_TOKENS).then(t => t ?? '');
}

/** The whole pass over one model: answer all questions, grade, and store when
 *  enough are graded. Returns the number of questions graded. */
async function evaluarModelo(
  deps: EvaluationDeps,
  db: Db,
  modelo: { dbId: number; displayName: string },
  preguntas: Pregunta[],
  judgeDbId: number | null,
  fecha: string,
): Promise<number> {
  const responder = deps.responder ?? ((m, p, d) => responderDefault(d, m, p));
  const juzgar = deps.juzgar ?? ((j, p, r, d) => juzgarDefault(d, j, p, r));

  const porPregunta: PreguntaDetalle[] = [];
  if (judgeDbId === null) {
    estado.errores.push(`sin-juez: ${modelo.displayName}`);
    return 0;
  }
  for (const p of preguntas) {
    let respuesta: string | null = null;
    try {
      respuesta = await responder(modelo.dbId, p, db);
    } catch {
      respuesta = null;
    }
    if (respuesta == null || respuesta.trim() === '') {
      estado.errores.push(`respuesta: ${modelo.displayName} / ${p.id}`);
      porPregunta.push({ id: p.id, categoria: p.categoria, nota: null });
      continue;
    }
    let nota: number | null = null;
    try {
      const crudo = await juzgar(judgeDbId, p, respuesta, db);
      nota = parsearNota(crudo);
      if (nota === null) {
        // Single retry, as the task requires.
        const crudo2 = await juzgar(judgeDbId, p, respuesta, db);
        nota = parsearNota(crudo2);
      }
    } catch {
      nota = null;
    }
    if (nota === null) estado.errores.push(`descartada: ${modelo.displayName} / ${p.id}`);
    porPregunta.push({ id: p.id, categoria: p.categoria, nota });
  }

  const calificadas = porPregunta.filter(n => n.nota !== null);
  if (calificadas.length < MIN_PREGUNTAS) {
    estado.errores.push(`notas-insuficientes: ${modelo.displayName} (${calificadas.length}/${preguntas.length})`);
    return 0;
  }

  const puntaje = calificadas.reduce((s, n) => s + (n.nota ?? 0), 0) / calificadas.length / 10;
  // Per-category mean (null when the category has no graded question).
  const porCatGrades: Record<string, number[]> = {};
  for (const n of porPregunta) if (n.nota !== null) (porCatGrades[n.categoria] ??= []).push(n.nota);
  const porCategoria: Record<string, number | null> = {};
  for (const p of preguntas) porCategoria[p.categoria] = null;
  for (const [cat, notas] of Object.entries(porCatGrades)) {
    porCategoria[cat] = notas.reduce((s, n) => s + n, 0) / notas.length / 10;
  }

  const detalle: DetalleEvaluacion = {
    porPregunta,
    porCategoria,
    calificadas: calificadas.length,
    total: preguntas.length,
    juezModelDbId: judgeDbId,
    puntaje,
  };
  db.prepare(`
    INSERT INTO evaluaciones_modelos (model_db_id, puntaje, detalle, fecha)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(model_db_id) DO UPDATE SET
      puntaje = excluded.puntaje,
      detalle = excluded.detalle,
      fecha = excluded.fecha
  `).run(modelo.dbId, puntaje, JSON.stringify(detalle), fecha);
  return calificadas.length;
}

export interface ResultadoPasada {
  candidatos: number;
  guardados: number;
}

/** One evaluation pass. Sets the in-memory progress and re-sorts Default at
 *  the end. The seams in `deps` are what tests use to stand in for providers. */
export async function correrEvaluacion(forzar: boolean, deps: EvaluationDeps = {}): Promise<ResultadoPasada> {
  const db = getDb();
  const preguntas = deps.preguntas?.length ? deps.preguntas : cargarPreguntas();
  const ahoraMs = deps.now ? deps.now() : Date.now();
  const ordenar = deps.ordenar ?? (() => ordenarDefaultPorCapacidad());

  const { disponible, capacidad } = await rankingCapacidadDefault();
  const activos = modelosActivadosDefault(db).filter(m => disponible.get(m.dbId));
  const candidatos = forzar ? activos : activos.filter(m => !evaluadoReciente(db, m.dbId, ahoraMs));

  estado.total = candidatos.length;
  estado.hechos = 0;
  estado.errores = [];

  const fechaDePasada = new Date(ahoraMs).toISOString();
  await procesarEnParalelo(candidatos, PARALELISMO, async (modelo) => {
    estado.actual = modelo.displayName;
    const judge = elegirJuez(disponible, capacidad, modelo.dbId);
    await evaluarModelo(deps, db, modelo, preguntas, judge, fechaDePasada);
    estado.hechos++;
  });
  estado.actual = null;

  await ordenar();
  estado.ultima = fechaDePasada;

  // Count the rows this pass actually wrote: the stored fecha equals this
  // pass's timestamp. Skipped / insufficient models keep no (or an older) row.
  const evaluados = candidatos.filter(m => {
    const fila = db.prepare('SELECT fecha FROM evaluaciones_modelos WHERE model_db_id = ?').get(m.dbId) as { fecha: string } | undefined;
    return fila?.fecha === fechaDePasada;
  });
  return { candidatos: candidatos.length, guardados: evaluados.length };
}

