import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { getRoutingScores, setRoutingStrategy } from '../../services/router.js';
import { getDb, initDb } from '../../db/index.js';
import { addToActiveChain } from '../helpers/chain.js';

// Velocidad creíble (INV-T91, T96): las respuestas cortas (< 32 tokens o < 250 ms) no entran al rendimiento.

vi.mock('../../lib/crypto.js', async () => {
  const actual = await vi.importActual('../../lib/crypto.js');
  return { ...actual, decrypt: vi.fn(() => 'mocked-api-key') };
});

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;

function addModel(platform: string, modelId: string, priority: number): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO models (platform, model_id, display_name, intelligence_rank, speed_rank, size_label, monthly_token_budget, enabled, supports_vision, supports_tools)
    VALUES (?, ?, ?, 5, 1, 'Large', '~50M', 1, 0, 1)
  `).run(platform, modelId, modelId);
  const id = (db.prepare('SELECT id FROM models WHERE platform = ? AND model_id = ?').get(platform, modelId) as { id: number }).id;
  db.prepare('INSERT INTO fallback_config (model_db_id, priority, enabled) VALUES (?, ?, 1)').run(id, priority);
  addToActiveChain(id, priority);
  db.prepare("INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag, status, enabled) VALUES (?, 'k', 'enc', 'iv', 'tag', 'healthy', 1)").run(platform);
}

function addSuccesses(platform: string, modelId: string, n: number, outTokens: number, latencyMs: number): void {
  const ins = getDb().prepare(`
    INSERT INTO requests (platform, model_id, key_id, status, input_tokens, output_tokens, latency_ms, error, ttfb_ms)
    VALUES (?, ?, 1, 'success', 0, ?, ?, NULL, NULL)
  `);
  for (let i = 0; i < n; i++) ins.run(platform, modelId, outTokens, latencyMs);
}

describe('router: velocidad con muestras creíbles', () => {
  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    initDb(':memory:');
    getDb().exec('DELETE FROM fallback_config; DELETE FROM api_keys; DELETE FROM models; DELETE FROM requests;');
    setRoutingStrategy('balanced');
  });
  afterEach(() => {
    if (ORIGINAL_NODE_ENV === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = ORIGINAL_NODE_ENV;
  });

  it('las respuestas cortas no bajan el rendimiento de un modelo', () => {
    addModel('google', 'solo-largas', 1);
    addModel('groq', 'con-cortas', 2);
    addSuccesses('google', 'solo-largas', 20, 400, 4000);   // 100 tok/s
    addSuccesses('groq', 'con-cortas', 20, 400, 4000);      // mismas largas...
    addSuccesses('groq', 'con-cortas', 40, 3, 1500);        // ...más llamadas cortas (2 tok/s si contaran)
    const scores = new Map(getRoutingScores().scores.map(s => [s.modelId, s]));
    expect(scores.get('con-cortas')!.speed).toBeCloseTo(scores.get('solo-largas')!.speed, 5);
  });

  it('sin ninguna muestra creíble el rendimiento no se inventa: queda el valor inicial', () => {
    addModel('google', 'solo-cortas', 1);
    addModel('groq', 'nuevo', 2);
    addSuccesses('google', 'solo-cortas', 30, 5, 1200);
    const scores = new Map(getRoutingScores().scores.map(s => [s.modelId, s]));
    expect(scores.get('solo-cortas')!.speed).toBeCloseTo(scores.get('nuevo')!.speed, 5);
  });
});
