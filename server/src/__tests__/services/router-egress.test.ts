import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { routeRequest, refreshStatsCache, setRoutingStrategy, getRoutingScores, applyAvailabilityGuardrail } from '../../services/router.js';
import { recordEgressVerdict, resetEgressVerdicts, type EgressVerdictEntry } from '../../services/egress-availability.js';
import * as ratelimit from '../../services/ratelimit.js';
import { getDb, initDb } from '../../db/index.js';
import { addToActiveChain } from '../helpers/chain.js';

// Guardrail de disponibilidad real (INV-T91, T93): el veredicto de la última prueba desde la salida de red del
// usuario saca de las estrategias automáticas los modelos bloqueados/caídos, baja los limitados y no toca 'priority'.

vi.mock('../../services/ratelimit.js', async () => {
  const actual = await vi.importActual('../../services/ratelimit.js');
  return { ...actual, canMakeRequest: vi.fn(() => true), canUseTokens: vi.fn(() => true), isOnCooldown: vi.fn(() => false) };
});
vi.mock('../../lib/crypto.js', async () => {
  const actual = await vi.importActual('../../lib/crypto.js');
  return { ...actual, decrypt: vi.fn(() => 'mocked-api-key') };
});

const ORIGINAL_DEV_MODE = process.env.DEV_MODE;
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

function verdict(platform: string, modelId: string, v: EgressVerdictEntry['verdict'], ageMs = 0): void {
  recordEgressVerdict({ platform, modelId, keyId: 1, verdict: v, httpStatus: null, detail: '', probedAtMs: Date.now() - ageMs });
}

function picks(runs: number): Record<string, number> {
  const counts: Record<string, number> = {};
  for (let i = 0; i < runs; i++) {
    const r = routeRequest(100);
    counts[r.modelId] = (counts[r.modelId] ?? 0) + 1;
  }
  return counts;
}

describe('router: guardrail de disponibilidad real', () => {
  beforeEach(() => {
    process.env.DEV_MODE = 'true';
    process.env.NODE_ENV = 'test';
    initDb(':memory:');
    getDb().exec('DELETE FROM fallback_config; DELETE FROM api_keys; DELETE FROM models; DELETE FROM requests;');
    resetEgressVerdicts();
    vi.clearAllMocks();
    (ratelimit.canMakeRequest as any).mockReturnValue(true);
    (ratelimit.canUseTokens as any).mockReturnValue(true);
    (ratelimit.isOnCooldown as any).mockReturnValue(false);
  });

  afterEach(() => {
    resetEgressVerdicts();
    if (ORIGINAL_DEV_MODE === undefined) delete process.env.DEV_MODE; else process.env.DEV_MODE = ORIGINAL_DEV_MODE;
    if (ORIGINAL_NODE_ENV === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = ORIGINAL_NODE_ENV;
  });

  it('un modelo bloqueado por región sale de una estrategia automática', () => {
    addModel('google', 'bloqueado', 1);
    addModel('groq', 'libre', 2);
    verdict('google', 'bloqueado', 'region_blocked');
    setRoutingStrategy('balanced');
    refreshStatsCache(getDb(), true);
    const counts = picks(100);
    expect(counts['bloqueado'] ?? 0).toBe(0);
    expect(counts['libre']).toBe(100);
  });

  it('si todos están bloqueados, se intentan igual (la cadena nunca queda vacía)', () => {
    addModel('google', 'solo', 1);
    verdict('google', 'solo', 'unavailable');
    setRoutingStrategy('balanced');
    refreshStatsCache(getDb(), true);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(routeRequest(100).modelId).toBe('solo');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('google/solo (unavailable)'));
    warn.mockRestore();
  });

  it('applyAvailabilityGuardrail deja pasar a los neutros y a los limitados', () => {
    const fila = (platform: string, model_id: string) => ({ platform, model_id, key_id: null }) as any;
    verdict('a', 'caido', 'lane_locked');
    verdict('b', 'limitado', 'throttled');
    const chain = [fila('a', 'caido'), fila('b', 'limitado'), fila('c', 'sin-dato')];
    expect(applyAvailabilityGuardrail(chain).map(e => e.model_id)).toEqual(['limitado', 'sin-dato']);
  });

  it('throttled baja el puntaje; available fresco no lo baja; un dato viejo es neutro', () => {
    addModel('google', 'limitado', 1);
    addModel('groq', 'fresco', 2);
    addModel('mistral', 'viejo', 3);
    addModel('cohere', 'sin-dato', 4);
    verdict('google', 'limitado', 'throttled');
    verdict('groq', 'fresco', 'available');
    verdict('mistral', 'viejo', 'region_blocked', 7 * 60 * 60 * 1000);
    setRoutingStrategy('balanced');
    const scores = new Map(getRoutingScores().scores.map(s => [s.modelId, s]));
    expect(scores.get('limitado')!.availability).toBe(0.3);
    expect(scores.get('fresco')!.availability).toBe(1.05);
    expect(scores.get('viejo')!.availability).toBe(1);
    expect(scores.get('sin-dato')!.availability).toBe(1);
    expect(scores.get('limitado')!.score).toBeLessThan(scores.get('sin-dato')!.score);
  });

  it("'priority' (orden manual) ignora el guardrail", () => {
    addModel('google', 'primero', 1);
    addModel('groq', 'segundo', 2);
    verdict('google', 'primero', 'region_blocked');
    setRoutingStrategy('priority');
    refreshStatsCache(getDb(), true);
    expect(picks(20)['primero']).toBe(20);
  });
});
