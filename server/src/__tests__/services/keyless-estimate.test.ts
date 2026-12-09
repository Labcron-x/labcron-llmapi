import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { initDb, getDb } from '../../db/index.js';
import { keylessMonthlyEstimate } from '../../services/keyless-estimate.js';

beforeAll(() => {
  process.env.ENCRYPTION_KEY = '0'.repeat(64);
  initDb(':memory:');
});

beforeEach(() => {
  const db = getDb();
  db.prepare('DELETE FROM model_monthly_usage').run();
  db.prepare('DELETE FROM fallback_config').run();
  db.prepare('DELETE FROM profile_models').run();
  db.prepare('DELETE FROM models').run();
});

function addModel(id: number, platform: string, modelId: string, enabled = 1): void {
  getDb().prepare(`INSERT INTO models (id, platform, model_id, display_name, intelligence_rank, speed_rank, size_label, enabled)
                   VALUES (?, ?, ?, ?, 1, 1, 'M', ?)`).run(id, platform, modelId, modelId, enabled);
}

function addUsage(platform: string, modelId: string, month: string, tokens: number): void {
  getDb().prepare('INSERT INTO model_monthly_usage (platform, model_id, month, tokens) VALUES (?, ?, ?, ?)')
    .run(platform, modelId, month, tokens);
}

describe('keylessMonthlyEstimate', () => {
  it('proyecta el uso del mes al mes completo (día 10 a las 00:00 UTC de un mes de 31 días)', () => {
    addModel(1, 'kilo', 'a');
    addModel(2, 'ovh', 'b');
    addModel(3, 'kilo', 'apagado', 0);
    addModel(4, 'google', 'con-key');
    addUsage('kilo', 'a', '2026-12', 50_000_000);
    addUsage('ovh', 'b', '2026-12', 10_000_000);
    addUsage('google', 'con-key', '2026-12', 99_000_000);

    const r = keylessMonthlyEstimate(getDb(), ['kilo', 'ovh'], new Date(Date.UTC(2026, 11, 10)));
    expect(r).toEqual({ used: 60_000_000, estimate: Math.round(60_000_000 / 9 * 31), models: 2 });
  });

  it('el uso de otro mes no cuenta', () => {
    addModel(1, 'kilo', 'a');
    addUsage('kilo', 'a', '2026-11', 80_000_000);
    expect(keylessMonthlyEstimate(getDb(), ['kilo'], new Date(Date.UTC(2026, 11, 5)))).toEqual({ used: 0, estimate: 0, models: 1 });
  });

  it('el primer día no divide por menos de un día (el estimado nunca baja de lo usado)', () => {
    addModel(1, 'kilo', 'a');
    addUsage('kilo', 'a', '2026-12', 3_000_000);
    const r = keylessMonthlyEstimate(getDb(), ['kilo'], new Date(Date.UTC(2026, 11, 1, 6)));
    expect(r.estimate).toBe(3_000_000 * 31);
  });

  it('sin proveedores sin key devuelve ceros', () => {
    expect(keylessMonthlyEstimate(getDb(), [], new Date())).toEqual({ used: 0, estimate: 0, models: 0 });
  });
});
