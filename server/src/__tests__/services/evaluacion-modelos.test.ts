import { describe, it, expect, beforeEach, vi } from 'vitest';
import { initDb, getDb } from '../../db/index.js';
import { encrypt } from '../../lib/crypto.js';
import {
  correrEvaluacion, parsearNota, elegirJuez, promptJuez, cargarPreguntas,
  type Pregunta,
} from '../../services/evaluacion-modelos.js';

const PLATFORM = 'evaltest';

function defaultProfileId(): number {
  return (getDb().prepare("SELECT id FROM profiles WHERE type = 'default'").get() as { id: number }).id;
}

function addModel(modelId: string, rank: number): number {
  const r = getDb().prepare(`
    INSERT INTO models (platform, model_id, display_name, intelligence_rank, speed_rank, size_label, enabled)
    VALUES (?, ?, ?, ?, 5, 'Large', 1)
  `).run(PLATFORM, modelId, `Eval ${modelId}`, rank);
  return Number(r.lastInsertRowid);
}

function addKey() {
  const secret = encrypt('eval-test-key');
  getDb().prepare(`
    INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag, status, enabled)
    VALUES (?, 'eval', ?, ?, ?, 'healthy', 1)
  `).run(PLATFORM, secret.encrypted, secret.iv, secret.authTag);
}

function setDefaultChain(ids: number[]) {
  const db = getDb();
  const pid = defaultProfileId();
  db.prepare('DELETE FROM profile_models WHERE profile_id = ?').run(pid);
  ids.forEach((id, i) => db.prepare(
    'INSERT INTO profile_models (profile_id, model_db_id, priority, enabled) VALUES (?, ?, ?, 1)',
  ).run(pid, id, i + 1));
}

function fila(id: number): { puntaje: number; detalle: string; fecha: string } | undefined {
  return getDb().prepare('SELECT puntaje, detalle, fecha FROM evaluaciones_modelos WHERE model_db_id = ?')
    .get(id) as { puntaje: number; detalle: string; fecha: string } | undefined;
}

function preguntas(n: number): Pregunta[] {
  const cats: Pregunta['categoria'][] = ['codigo', 'espanol', 'razonamiento', 'resumen'];
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i}`, categoria: cats[i % 4], pregunta: `pregunta ${i}`, criterio: `criterio ${i}`,
  }));
}

const NOW = Date.parse('2026-12-06T12:00:00Z');

describe('own-test evaluation (T66)', () => {
  let fuerte: number;
  let debil: number;

  beforeEach(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    fuerte = addModel('eval-strong', 1);
    debil = addModel('eval-weak', 90);
    setDefaultChain([debil, fuerte]);
    addKey();
  });

  it('stores the mean grade / 10 and re-sorts Default afterwards', async () => {
    const ordenar = vi.fn(async () => {});
    const res = await correrEvaluacion(false, {
      preguntas: preguntas(12),
      now: () => NOW,
      responder: async () => 'respuesta',
      juzgar: async () => '{"nota": 7}',
      ordenar,
    });
    expect(res).toEqual({ candidatos: 2, guardados: 2 });
    expect(fila(debil)?.puntaje).toBeCloseTo(0.7);
    expect(fila(debil)?.fecha).toBe(new Date(NOW).toISOString());
    expect(ordenar).toHaveBeenCalledTimes(1);
  });

  it('never lets a model judge itself', async () => {
    const pares: Array<[number, number]> = [];
    await correrEvaluacion(false, {
      preguntas: preguntas(12),
      now: () => NOW,
      responder: async (m) => `r${m}`,
      juzgar: async (juez, _p, respuesta) => {
        pares.push([juez, Number(respuesta.slice(1))]);
        return '{"nota": 5}';
      },
      ordenar: async () => {},
    });
    expect(pares.length).toBeGreaterThan(0);
    for (const [juez, evaluado] of pares) expect(juez).not.toBe(evaluado);
    // The strongest other model judges the weak one.
    expect(pares.some(([juez, ev]) => ev === debil && juez === fuerte)).toBe(true);
  });

  it('retries an unreadable verdict once, then discards the question', async () => {
    let llamadas = 0;
    await correrEvaluacion(false, {
      preguntas: preguntas(12),
      now: () => NOW,
      responder: async () => 'respuesta',
      juzgar: async () => { llamadas++; return 'no sé'; },
      ordenar: async () => {},
    });
    // 2 models × 12 questions × (1 + 1 retry).
    expect(llamadas).toBe(48);
    expect(fila(debil)).toBeUndefined();
  });

  it('does not store a model with fewer than 12 graded questions', async () => {
    await correrEvaluacion(false, {
      preguntas: preguntas(14),
      now: () => NOW,
      // 3 of 14 answers fail → 11 graded for every model.
      responder: async (_m, p) => (['p0', 'p1', 'p2'].includes(p.id) ? null : 'respuesta'),
      juzgar: async () => '{"nota": 9}',
      ordenar: async () => {},
    });
    expect(fila(debil)).toBeUndefined();
    expect(fila(fuerte)).toBeUndefined();
  });

  it('skips models evaluated in the last 7 days unless forced', async () => {
    const hace3dias = new Date(NOW - 3 * 86_400_000).toISOString();
    getDb().prepare('INSERT INTO evaluaciones_modelos (model_db_id, puntaje, detalle, fecha) VALUES (?, 0.5, ?, ?)')
      .run(debil, '{}', hace3dias);
    const deps = {
      preguntas: preguntas(12),
      now: () => NOW,
      responder: async () => 'respuesta',
      juzgar: async () => '{"nota": 8}',
      ordenar: async () => {},
    };

    const normal = await correrEvaluacion(false, deps);
    expect(normal.candidatos).toBe(1);
    expect(fila(debil)?.fecha).toBe(hace3dias);

    const forzada = await correrEvaluacion(true, deps);
    expect(forzada.candidatos).toBe(2);
    expect(fila(debil)?.puntaje).toBeCloseTo(0.8);
  });

  it('skips a model whose provider has no active key', async () => {
    const sinKey = getDb().prepare(`
      INSERT INTO models (platform, model_id, display_name, intelligence_rank, speed_rank, size_label, enabled)
      VALUES ('evalnokey', 'eval-nokey', 'No key', 1, 5, 'Large', 1)
    `).run().lastInsertRowid as number;
    setDefaultChain([debil, fuerte, Number(sinKey)]);
    const res = await correrEvaluacion(false, {
      preguntas: preguntas(12), now: () => NOW,
      responder: async () => 'r', juzgar: async () => '{"nota":6}', ordenar: async () => {},
    });
    expect(res.candidatos).toBe(2);
    expect(fila(Number(sinKey))).toBeUndefined();
  });
});

describe('own-test helpers (T66)', () => {
  it('parses verdicts, clamps them and rejects garbage', () => {
    expect(parsearNota('{"nota": 7}')).toBe(7);
    expect(parsearNota('Mi veredicto: {"nota": "9"} listo')).toBe(9);
    expect(parsearNota('{"nota": 14}')).toBe(10);
    expect(parsearNota('{"nota": -3}')).toBe(0);
    expect(parsearNota('siete')).toBeNull();
    expect(parsearNota('{"puntos": 7}')).toBeNull();
  });

  it('picks the strongest available judge other than the evaluated model', () => {
    const disp = new Map([[1, true], [2, true], [3, false]]);
    const cap = new Map([[1, { puntaje: 0.9 }], [2, { puntaje: 0.5 }], [3, { puntaje: 1 }]]);
    expect(elegirJuez(disp, cap, 2)).toBe(1);
    expect(elegirJuez(disp, cap, 1)).toBe(2);
    expect(elegirJuez(new Map([[1, true]]), cap, 1)).toBeNull();
  });

  it('keeps the judge prompt blind to the model name', () => {
    const prompt = promptJuez({ id: 'x', categoria: 'codigo', pregunta: 'Q', criterio: 'C' }, 'A');
    expect(prompt).toContain('Q');
    expect(prompt).toContain('C');
    expect(prompt).not.toMatch(/modelo evaluado|model name/i);
  });

  it('ships 24 questions, 6 per category', () => {
    const qs = cargarPreguntas();
    expect(qs).toHaveLength(24);
    const porCat: Record<string, number> = {};
    for (const q of qs) porCat[q.categoria] = (porCat[q.categoria] ?? 0) + 1;
    expect(porCat).toEqual({ codigo: 6, espanol: 6, razonamiento: 6, resumen: 6 });
  });
});
