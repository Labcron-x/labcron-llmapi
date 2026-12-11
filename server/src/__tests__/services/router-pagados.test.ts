import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { getDb, initDb } from '../../db/index.js';
import { clientContextMiddleware, setRequestRoutingStrategy } from '../../lib/client-context.js';
import { benchForTools, resetToolCapability, toolCapabilityKey } from '../../lib/tool-capability.js';
import { recordEgressVerdict, resetEgressVerdicts } from '../../services/egress-availability.js';
import * as motorLocal from '../../services/motor-local.js';
import { clearCooldownEarly, setCooldown } from '../../services/ratelimit.js';
import {
  clearAllPenalties, getPagadosPrimero, getRoutingScores, preferLabcronLocal, recordRateLimitHit, refreshStatsCache,
  resolveModelGroupCandidates, routeRequest, setExploreEnabled, setMinReliabilityFloor,
  setPagadosPrimero, setRoutingStrategy, type ChainRow,
} from '../../services/router.js';
import { addToActiveChain } from '../helpers/chain.js';

vi.mock('../../lib/crypto.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../lib/crypto.js')>(),
  decrypt: vi.fn(() => 'mocked-api-key'),
}));

const OPENAI = 'https://api.openai.com/v1';
const ANTHROPIC = 'https://api.anthropic.com/v1';

function addModel(platform: string, modelId: string, priority: number, scope = '', contextWindow = 100_000) {
  const db = getDb();
  const keyId = Number(db.prepare(`
    INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag, status, enabled, base_url)
    VALUES (?, ?, 'enc', 'iv', 'tag', 'healthy', 1, ?)
  `).run(platform, modelId, scope || null).lastInsertRowid);
  const id = Number(db.prepare(`
    INSERT INTO models (
      platform, model_id, display_name, intelligence_rank, speed_rank, size_label, monthly_token_budget,
      enabled, supports_vision, supports_tools, context_window, key_id, endpoint_scope
    )
    VALUES (?, ?, ?, 3, 1, 'Large', '~50M', 1, 0, 1, ?, ?, ?)
  `).run(platform, modelId, modelId, contextWindow, scope ? keyId : null, scope).lastInsertRowid);
  db.prepare('INSERT INTO fallback_config (model_db_id, priority, enabled) VALUES (?, ?, 1)').run(id, priority);
  addToActiveChain(id, priority);
  return { id, platform, modelId, keyId };
}

function addHistory(model: ReturnType<typeof addModel>, status: 'success' | 'error') {
  const insert = getDb().prepare(`
    INSERT INTO requests (platform, model_id, key_id, status, input_tokens, output_tokens, latency_ms, ttfb_ms)
    VALUES (?, ?, ?, ?, 100, ?, 500, 100)
  `);
  for (let i = 0; i < 40; i++) {
    insert.run(model.platform, model.modelId, model.keyId, status, status === 'success' ? 200 : 0);
  }
}

function pick(preferred?: number, chain?: ChainRow[], { estimatedTokens = 100, requireTools = false } = {}) {
  const route = routeRequest(estimatedTokens, undefined, preferred, false, requireTools, undefined, chain);
  route.release?.();
  return route.modelId;
}

describe('paid keys first', () => {
  beforeEach(() => {
    vi.stubEnv('DEV_MODE', 'true');
    initDb(':memory:');
    getDb().exec('DELETE FROM fallback_config; DELETE FROM api_keys; DELETE FROM models; DELETE FROM requests;');
    vi.spyOn(Math, 'random').mockReturnValue(0.01);
  });

  afterEach(() => {
    clearAllPenalties();
    resetEgressVerdicts();
    resetToolCapability();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('defaults to on when the setting has never been saved', () => {
    expect(getPagadosPrimero()).toBe(true);
  });

  it.each(['priority', 'balanced'] as const)('puts a worse paid row first in %s only when enabled', strategy => {
    addHistory(addModel('google', 'free', 1), 'success');
    addHistory(addModel('custom', 'paid', 2, OPENAI), 'error');
    setRoutingStrategy(strategy);
    refreshStatsCache(getDb(), true);

    expect(pick()).toBe('paid');
    setPagadosPrimero(false);
    expect(pick()).toBe('free');
  });

  it.each(['priority', 'balanced'] as const)('keeps the full %s order with no paid rows', strategy => {
    const ids = [
      addModel('google', 'gemini', 1),
      addModel('groq', 'groq', 2),
      addModel('custom', 'lookalike', 3, 'https://api.openai.com.evil.test/v1'),
      addModel('custom', 'relay', 4, 'https://relay.example.test/v1'),
      addModel('custom', 'legacy', 5),
    ].map(model => model.id);
    setRoutingStrategy(strategy);
    refreshStatsCache(getDb(), true);
    setPagadosPrimero(false);
    const baseline = resolveModelGroupCandidates(ids).map(row => row.model_db_id);
    setPagadosPrimero(true);
    expect(resolveModelGroupCandidates(ids).map(row => row.model_db_id)).toEqual(baseline);

    const paid = addModel('custom', 'paid', 6, OPENAI);
    expect(resolveModelGroupCandidates([...ids, paid.id])[0]?.model_db_id).toBe(paid.id);
  });

  it('keeps a penalized paid row ahead of another paid row in manual order', () => {
    const paid = addModel('custom', 'paid', 1, OPENAI);
    addModel('custom', 'other-paid', 2, ANTHROPIC);
    setRoutingStrategy('priority');
    for (let i = 0; i < 4; i++) recordRateLimitHit(paid.id);

    expect(pick()).toBe('paid');
    setPagadosPrimero(false);
    expect(pick()).toBe('other-paid');
  });

  it('exempts a failing paid row from the score penalty and reliability floor', () => {
    const paid = addModel('custom', 'paid', 2, OPENAI);
    addHistory(paid, 'error');
    addHistory(addModel('google', 'free', 1), 'success');
    setRoutingStrategy('balanced');
    setMinReliabilityFloor(0.8);
    refreshStatsCache(getDb(), true);
    for (let i = 0; i < 4; i++) recordRateLimitHit(paid.id);

    expect(pick()).toBe('paid');
    expect(getRoutingScores().scores.find(row => row.modelDbId === paid.id)?.rateLimit).toBe(1);
    setPagadosPrimero(false);
    expect(pick()).toBe('free');
    expect(getRoutingScores().scores.find(row => row.modelDbId === paid.id)?.rateLimit).toBeLessThan(1);
  });

  it('falls through on cooldown and puts the recovered key first again', () => {
    addModel('google', 'free', 1);
    const { keyId } = addModel('custom', 'paid', 2, OPENAI);
    setRoutingStrategy('priority');
    expect(pick()).toBe('paid');

    setCooldown('custom', 'paid', keyId);
    try {
      expect(pick()).toBe('free');
    } finally {
      clearCooldownEarly('custom', 'paid', keyId);
    }
    expect(pick()).toBe('paid');
  });

  it.each(['priority', 'balanced'] as const)('skips an unavailable paid endpoint in %s', strategy => {
    addModel('google', 'free', 1);
    const { keyId } = addModel('custom', 'paid', 2, OPENAI);
    setRoutingStrategy(strategy);
    recordEgressVerdict({
      platform: 'custom', modelId: 'paid', keyId, verdict: 'unavailable',
      httpStatus: null, detail: '', probedAtMs: Date.now(),
    });
    expect(pick()).toBe('free');
  });

  it('skips exploration when a paid row is present and still honors a pin', () => {
    const free = addModel('google', 'free', 1);
    addHistory(addModel('custom', 'paid', 2, OPENAI), 'success');
    setRoutingStrategy('balanced');
    setExploreEnabled(true);
    refreshStatsCache(getDb(), true);

    expect(pick()).toBe('paid');
    expect(pick(free.id)).toBe('free');
    setPagadosPrimero(false);
    expect(pick()).toBe('free');
  });

  it('keeps a literal match ahead of a paid slug match', () => {
    const free = addModel('google', 'free', 2);
    const paid = addModel('custom', 'paid', 1, OPENAI);
    setRoutingStrategy('priority');
    const chain = resolveModelGroupCandidates([paid.id, free.id], new Set([paid.id]));
    expect(chain.map(row => row.model_db_id)).toEqual([free.id, paid.id]);
    expect(pick(undefined, chain)).toBe('free');
  });

  it('defers a paid model behind one that fits the context margin', () => {
    addModel('google', 'free', 1);
    addModel('custom', 'paid', 2, OPENAI, 64_000);
    setRoutingStrategy('priority');

    // 60k fits the advertised 64k window, but needs 75k with the safety margin.
    expect(pick(undefined, undefined, { estimatedTokens: 65_000 })).toBe('free');
    expect(pick(undefined, undefined, { estimatedTokens: 60_000 })).toBe('free');
  });

  it('defers a paid model benched for tools behind one that accepts tools', () => {
    addModel('google', 'free', 1);
    addModel('custom', 'paid', 2, OPENAI);
    setRoutingStrategy('priority');
    benchForTools(toolCapabilityKey('custom', 'paid', OPENAI));

    expect(pick()).toBe('paid');
    expect(pick(undefined, undefined, { requireTools: true })).toBe('free');
  });

  it('applies Labcron local preference after paid rows', () => {
    const localScope = 'http://127.0.0.1:11434/v1';
    addModel('custom', 'local', 1, localScope);
    addModel('custom', 'paid', 2, OPENAI);
    setRoutingStrategy('labcron');
    vi.spyOn(motorLocal, 'alcanceMotorLocalEncendido').mockReturnValue(localScope);
    vi.stubEnv('REQUEST_ANALYTICS_LOG_CLIENT', 'false');

    clientContextMiddleware({} as Request, {} as Response, () => {
      setRequestRoutingStrategy('fastest');
      preferLabcronLocal(1000, vi.fn());
      expect(pick()).toBe('paid');
      setPagadosPrimero(false);
      expect(pick()).toBe('local');
    });
  });
});
