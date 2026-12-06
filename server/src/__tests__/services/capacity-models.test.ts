import { describe, it, expect, beforeEach } from 'vitest';
import { initDb, getDb } from '../../db/index.js';
import { encrypt } from '../../lib/crypto.js';
import { rankingCapacidadDefault, ordenarDefaultPorCapacidad, normalizarModelo } from '../../services/capacidad-modelos.js';

function defaultProfileId(): number {
  return (getDb().prepare("SELECT id FROM profiles WHERE type = 'default'").get() as { id: number }).id;
}

function addModel(platform: string, modelId: string, rank: number, sizeLabel: string): number {
  const r = getDb().prepare(`
    INSERT INTO models (platform, model_id, display_name, intelligence_rank, speed_rank, size_label, enabled)
    VALUES (?, ?, ?, ?, 5, ?, 1)
  `).run(platform, modelId, `Test ${modelId}`, rank, sizeLabel);
  return Number(r.lastInsertRowid);
}

function addKey(platform: string, status = 'healthy') {
  const secret = encrypt('capacity-test-key');
  getDb().prepare(`
    INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag, status, enabled)
    VALUES (?, 'cap', ?, ?, ?, ?, 1)
  `).run(platform, secret.encrypted, secret.iv, secret.authTag, status);
}

function setDefaultChain(modelIds: number[], enabledFlags?: number[]) {
  const db = getDb();
  const profileId = defaultProfileId();
  db.prepare('DELETE FROM profile_models WHERE profile_id = ?').run(profileId);
  modelIds.forEach((id, i) => {
    db.prepare('INSERT INTO profile_models (profile_id, model_db_id, priority, enabled) VALUES (?, ?, ?, ?)')
      .run(profileId, id, i + 1, enabledFlags?.[i] ?? 1);
  });
}

function chainOrder(): number[] {
  return getDb().prepare(
    'SELECT model_db_id FROM profile_models WHERE profile_id = ? ORDER BY priority ASC',
  ).all(defaultProfileId()).map((r: { model_db_id: number }) => r.model_db_id);
}

function addRequests(modelDbId: number, platform: string, modelId: string, status: string, error: string | null) {
  getDb().prepare(`
    INSERT INTO requests (platform, model_id, status, input_tokens, output_tokens, latency_ms, error, request_type, model_db_id)
    VALUES (?, ?, ?, 0, 0, 0, ?, 'chat', ?)
  `).run(platform, modelId, status, error, modelDbId);
}

describe('Default capacity order (T64)', () => {
  beforeEach(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
  });

  it('puts a keyless provider after every available one, even with a better raw score', async () => {
    const smart = addModel('cerebras', 'smart-model', 1, 'Frontier');
    const dumb = addModel('groq', 'dumb-model', 90, 'Small');
    setDefaultChain([smart, dumb]);
    addKey('groq'); // only groq is usable → dumb is disponible, smart is not

    await ordenarDefaultPorCapacidad();
    expect(chainOrder()).toEqual([dumb, smart]);

    // A key for the smart provider makes it available, so it climbs to its place.
    addKey('cerebras');
    await ordenarDefaultPorCapacidad();
    expect(chainOrder()).toEqual([smart, dumb]);
  });

  it('preserves each row’s enabled flag across a capacity re-sort', async () => {
    const a = addModel('groq', 'm-a', 10, 'Large');
    const b = addModel('groq', 'm-b', 20, 'Large');
    setDefaultChain([a, b], [0, 1]); // a off, b on
    addKey('groq');

    await ordenarDefaultPorCapacidad();

    const flags = new Map(getDb().prepare(
      'SELECT model_db_id, enabled FROM profile_models WHERE profile_id = ?',
    ).all(defaultProfileId()).map((r: { model_db_id: number; enabled: number }) => [r.model_db_id, r.enabled]));
    expect(flags.get(a)).toBe(0);
    expect(flags.get(b)).toBe(1);
  });

  it('assigns nivel by thirds over the available models only', async () => {
    const ids: number[] = [];
    for (let i = 0; i < 9; i++) {
      const platform = `prov-${i}`;
      ids.push(addModel(platform, `m-${i}`, i + 1, 'Frontier'));
      addKey(platform);
    }
    setDefaultChain(ids);

    const { disponible, capacidad } = await rankingCapacidadDefault();
    ids.forEach(id => expect(disponible.get(id)).toBe(true));
    const niveles = ids.map(id => capacidad.get(id)?.nivel);
    expect(niveles.filter(n => n === 'potente')).toHaveLength(3);
    expect(niveles.filter(n => n === 'equilibrado')).toHaveLength(3);
    expect(niveles.filter(n => n === 'ligero')).toHaveLength(3);
  });

  it('marks a model as keyless and its nivel null', async () => {
    const withKey = addModel('groq', 'wkey', 5, 'Frontier');
    const keyless = addModel('cerebras', 'nokey', 5, 'Frontier');
    setDefaultChain([withKey, keyless]);
    addKey('groq'); // cerebras has no key

    const { disponible, capacidad } = await rankingCapacidadDefault();
    expect(disponible.get(withKey)).toBe(true);
    expect(disponible.get(keyless)).toBe(false);
    expect(capacidad.get(keyless)?.nivel).toBeNull();
  });

  it('computes puntaje from all three sources when present', async () => {
    const m = addModel('captest', 'llama-3.3-70b-versatile', 50, 'Large');
    setDefaultChain([m]);
    addKey('captest');
    getDb().prepare("INSERT INTO evaluaciones_modelos (model_db_id, puntaje, detalle, fecha) VALUES (?, 0.8, '{}', datetime('now'))").run(m);
    addRequests(m, 'captest', 'llama-3.3-70b-versatile', 'success', null);

    const { capacidad } = await rankingCapacidadDefault();
    const c = capacidad.get(m)!;
    expect(c.fuentes.propia).toBe(0.8);
    expect(c.fuentes.benchmarks).not.toBeNull();
    expect(c.fuentes.fiabilidad).not.toBeNull();
    expect(c.estimado).toBe(false);
    // puntaje is a convex combination of the three parts, so it sits between them.
    const vals = [c.fuentes.propia!, c.fuentes.benchmarks!, c.fuentes.fiabilidad!];
    expect(c.puntaje).toBeGreaterThanOrEqual(Math.min(...vals));
    expect(c.puntaje).toBeLessThanOrEqual(Math.max(...vals));
  });

  it('renormalises weights when a source is missing', async () => {
    const onlyPropia = addModel('groq', 'no-match-propia', 50, 'Large');
    setDefaultChain([onlyPropia]);
    addKey('groq');
    getDb().prepare("INSERT INTO evaluaciones_modelos (model_db_id, puntaje, detalle, fecha) VALUES (?, 0.4, '{}', datetime('now'))").run(onlyPropia);

    const { capacidad } = await rankingCapacidadDefault();
    const c = capacidad.get(onlyPropia)!;
    expect(c.fuentes.propia).toBe(0.4);
    expect(c.fuentes.benchmarks).toBeNull();
    expect(c.fuentes.fiabilidad).toBeNull();
    // Only propia survives → the renormalised puntaje equals the propia value.
    expect(c.puntaje).toBeCloseTo(0.4);
    expect(c.estimado).toBe(false);
  });

  it('falls back to an estimated score when no source is available', async () => {
    const m = addModel('groq', 'no-source-at-all', 50, 'Large');
    setDefaultChain([m]);
    addKey('groq');

    const { capacidad } = await rankingCapacidadDefault();
    const c = capacidad.get(m)!;
    expect(c.fuentes.propia).toBeNull();
    expect(c.fuentes.benchmarks).toBeNull();
    expect(c.fuentes.fiabilidad).toBeNull();
    expect(c.estimado).toBe(true);
    // Estimated path is bounded to [0,1].
    expect(c.puntaje).toBeGreaterThanOrEqual(0);
    expect(c.puntaje).toBeLessThanOrEqual(1);
  });

  it('does not break when the benchmarks file is absent', async () => {
    // The catalog has no row whose id matches a benchmark pattern, so the
    // source stays null regardless of file contents; a missing file must not
    // throw. A no-benchmark model with a live provider is still ranked.
    const m = addModel('groq', 'unknown-model-id', 40, 'Medium');
    setDefaultChain([m]);
    addKey('groq');

    await expect(rankingCapacidadDefault()).resolves.toEqual(expect.objectContaining({
      capacidad: expect.anything(),
      disponible: expect.anything(),
    }));
  });
});

describe('benchmark name matching (T63/T64)', () => {
  beforeEach(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
  });

  it('normalises provider ids to the base model name', () => {
    for (const id of ['llama-3.3-70b-versatile', 'meta-llama/llama-3.3-70b-instruct:free', 'accounts/fireworks/models/llama-v3p3-70b-instruct']) {
      expect(normalizarModelo(id)).toBe('llama-3.3-70b');
    }
  });

  it('matches whole name pieces only and finds the same score for every provider alias', async () => {
    addKey('captest');
    const a = addModel('captest', 'llama-3.3-70b-versatile', 50, 'Large');
    const b = addModel('captest', 'meta-llama/llama-3.3-70b-instruct:free', 50, 'Large');
    const c = addModel('captest', 'gpt-50-imaginario', 50, 'Large');
    setDefaultChain([a, b, c]);
    const { capacidad } = await rankingCapacidadDefault();
    expect(capacidad.get(a)!.fuentes.benchmarks).not.toBeNull();
    expect(capacidad.get(b)!.fuentes.benchmarks).toBe(capacidad.get(a)!.fuentes.benchmarks);
    expect(capacidad.get(c)!.fuentes.benchmarks).toBeNull();
  });

  it('does not penalise a model for running out of quota (T64)', async () => {
    const conCuota = addModel('captest', 'quota-hit-model', 50, 'Large');
    const limpio = addModel('captest', 'clean-model', 50, 'Large');
    setDefaultChain([conCuota, limpio]);
    addKey('captest');
    for (let i = 0; i < 5; i++) {
      addRequests(conCuota, 'captest', 'quota-hit-model', 'success', null);
      addRequests(limpio, 'captest', 'clean-model', 'success', null);
    }
    addRequests(conCuota, 'captest', 'quota-hit-model', 'error', 'HTTP 429: Too Many Requests');
    addRequests(conCuota, 'captest', 'quota-hit-model', 'error', 'Daily quota exceeded');
    addRequests(conCuota, 'captest', 'quota-hit-model', 'canceled', null);

    const { capacidad } = await rankingCapacidadDefault();
    expect(capacidad.get(conCuota)!.fuentes.fiabilidad).toBe(capacidad.get(limpio)!.fuentes.fiabilidad);

    // A real failure still counts.
    addRequests(limpio, 'captest', 'clean-model', 'error', 'HTTP 500: upstream crashed');
    const despues = (await rankingCapacidadDefault()).capacidad;
    expect(despues.get(limpio)!.fuentes.fiabilidad!).toBeLessThan(despues.get(conCuota)!.fuentes.fiabilidad!);
  });
});
