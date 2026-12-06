import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response as ExpressResponse } from 'express';
import type { ChatMessage } from '@freellmapi/shared/types.js';
import { createApp } from '../../app.js';
import { getDb, getSetting, getUnifiedApiKey, initDb } from '../../db/index.js';
import { clientContextMiddleware } from '../../lib/client-context.js';
import { encrypt } from '../../lib/crypto.js';
import * as motorLocal from '../../services/motor-local.js';
import {
  applyDecisionRouting, getDecisionRoutingStats, resetDecisionRoutingCache, routingStrategyHeader,
} from '../../services/routing-decision.js';
import {
  effectiveRoutingStrategy, getActiveRoutingWeights, refreshStatsCache, resolveRoutingChain, routeRequest, setRoutingStrategy,
} from '../../services/router.js';
import { BANDIT_PRESETS } from '../../services/scoring.js';
import { mintDashboardToken } from '../helpers/auth.js';
import { addToActiveChain } from '../helpers/chain.js';

const LOCAL_SCOPE = 'http://127.0.0.1:18088/v1';
const HELLO: ChatMessage[] = [{ role: 'user', content: 'Hola' }];

function inRequest<T>(fn: () => Promise<T>): Promise<T> {
  const req = { headers: {}, ip: '127.0.0.1' } as Request;
  return new Promise<T>((resolve, reject) => {
    clientContextMiddleware(req, {} as ExpressResponse, () => { fn().then(resolve, reject); });
  });
}

function addModel(modelId: string, contextWindow: number, latency: number, scope = '', enabled = 1): number {
  const db = getDb();
  const platform = scope ? 'custom' : 'groq';
  const { encrypted, iv, authTag } = encrypt('test-key');
  const keyId = db.prepare(`
    INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag, status, enabled, base_url)
    VALUES (?, ?, ?, ?, ?, 'healthy', 1, ?)
  `).run(platform, modelId, encrypted, iv, authTag, scope || null).lastInsertRowid;
  const modelDbId = Number(db.prepare(`
    INSERT INTO models (platform, model_id, display_name, intelligence_rank, speed_rank, size_label,
                        context_window, enabled, endpoint_scope, key_id, supports_tools)
    VALUES (?, ?, ?, 1, 1, 'Small', ?, ?, ?, ?, 1)
  `).run(platform, modelId, modelId, contextWindow, enabled, scope, keyId).lastInsertRowid);
  db.prepare('INSERT INTO fallback_config (model_db_id, priority, enabled) VALUES (?, ?, 1)').run(modelDbId, modelDbId);
  addToActiveChain(modelDbId, modelDbId);
  const history = db.prepare(`
    INSERT INTO requests (platform, model_id, model_db_id, status, input_tokens, output_tokens, latency_ms, ttfb_ms)
    VALUES (?, ?, ?, 'success', 50, 300, ?, ?)
  `);
  for (let i = 0; i < 20; i++) history.run(platform, modelId, modelDbId, latency, latency / 4);
  return modelDbId;
}

function nextModel(skipModels?: Set<number>) {
  const route = routeRequest(50, undefined, undefined, false, false, skipModels);
  route.release();
  return route.modelId;
}

describe('Labcron Auto', () => {
  beforeEach(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    getDb().prepare('UPDATE models SET enabled = 0').run();
    resetDecisionRoutingCache();
  });
  afterEach(() => vi.restoreAllMocks());

  it('defaults to Labcron Auto on a fresh database and preserves an existing choice', () => {
    expect(getSetting('routing_strategy')).toBe('labcron');
    expect(getActiveRoutingWeights().weights).toEqual(BANDIT_PRESETS.balanced);
    expect(effectiveRoutingStrategy()).toBe('balanced');

    const db = getDb();
    setRoutingStrategy('reliable');
    initDb(':memory:', { factory: () => db });
    expect(getSetting('routing_strategy')).toBe('reliable');
  });

  it.each([
    { name: 'tools', messages: HELLO, tools: [{ type: 'function' }], preset: 'smartest' },
    { name: 'code', messages: [{ role: 'user', content: 'const x = 1' }], preset: 'smartest' },
    { name: 'long history', messages: [{ role: 'assistant', content: 'x'.repeat(15_997) }, ...HELLO], preset: 'smartest' },
    { name: 'long system prompt', messages: [{ role: 'system', content: 'x'.repeat(2001) }, ...HELLO], preset: 'smartest' },
    { name: 'a short greeting', messages: HELLO, preset: 'fastest' },
  ] as const)('classifies $name as $preset without calling a decision model', async ({ messages, preset, ...opts }) => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    await inRequest(async () => {
      const pick = await applyDecisionRouting(messages, 'tools' in opts ? { tools: [...opts.tools] } : {});
      expect(pick).toEqual({ strategy: preset, source: 'labcron' });
      expect(routingStrategyHeader(pick!)).toBe(`labcron:${preset}`);
      expect(effectiveRoutingStrategy()).toBe(preset);
    });
    expect(getDecisionRoutingStats()).toMatchObject({ counts: { [preset]: 1 }, fallbacks: {}, recent: [{ source: 'labcron' }] });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('leaves pinned models and the auto:fast axis alone', async () => {
    addModel('cloud', 8192, 1000);
    await inRequest(async () => {
      const setHeader = vi.fn();
      expect(await applyDecisionRouting(HELLO, { pinned: true, setHeader })).toBeNull();
      expect(await applyDecisionRouting(HELLO, { preset: resolveRoutingChain('auto:fast').strategyOverride, setHeader })).toBeNull();
      expect(effectiveRoutingStrategy()).toBe('balanced');
      expect(setHeader).not.toHaveBeenCalled();
    });
    expect(getDecisionRoutingStats().recent).toEqual([]);
  });

  it.each([
    { name: 'an eligible local model', scope: LOCAL_SCOPE, context: 1025, enabled: 1, expected: 'local' },
    { name: 'insufficient local context', scope: LOCAL_SCOPE, context: 1024, enabled: 1, expected: 'cloud' },
    { name: 'the motor off', scope: null, context: 8192, enabled: 1, expected: 'cloud' },
    { name: 'a disabled local model', scope: LOCAL_SCOPE, context: 8192, enabled: 0, expected: 'cloud' },
    { name: 'a different endpoint', scope: 'http://127.0.0.1:18089/v1', context: 8192, enabled: 1, expected: 'cloud' },
  ])('orders a simple request with $name', async ({ scope, context, enabled, expected }) => {
    const localId = addModel('local', context, 30_000, LOCAL_SCOPE, enabled);
    addModel('cloud', 8192, 500);
    refreshStatsCache(getDb(), true);
    vi.spyOn(Math, 'random').mockReturnValue(0.25);
    vi.spyOn(motorLocal, 'alcanceMotorLocalEncendido').mockReturnValue(scope);
    setRoutingStrategy('fastest');
    expect(nextModel()).toBe('cloud');
    setRoutingStrategy('labcron');

    await inRequest(async () => {
      const setHeader = vi.fn();
      const pick = await applyDecisionRouting(HELLO, { setHeader });
      expect(nextModel()).toBe(expected);
      const header = expected === 'local' ? 'labcron:fastest-local' : 'labcron:fastest';
      expect(setHeader).toHaveBeenLastCalledWith(header);
      expect(routingStrategyHeader(pick!)).toBe(header);
      if (expected === 'local') expect(nextModel(new Set([localId]))).toBe('cloud');
    });
  });

  it('accepts Labcron Auto via PUT and reports its picks on the three chat surfaces', async () => {
    addModel('local', 8192, 30_000, LOCAL_SCOPE);
    addModel('cloud', 8192, 500);
    vi.spyOn(motorLocal, 'alcanceMotorLocalEncendido').mockReturnValue(LOCAL_SCOPE);
    const fetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (!url.startsWith(`${LOCAL_SCOPE}/`) && !url.startsWith('https://api.groq.com/')) {
        throw new Error(`Unexpected upstream: ${url}`);
      }
      const { model } = JSON.parse(String(init?.body));
      return Response.json({
        id: 'chatcmpl-test', object: 'chat.completion', created: 1, model,
        choices: [{ index: 0, message: { role: 'assistant', content: 'Hola' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      });
    });
    const dashboardToken = mintDashboardToken();
    const server = createApp().listen(0, '127.0.0.1');
    try {
      if (!server.listening) await new Promise<void>(resolve => server.once('listening', resolve));
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Expected a local HTTP port');
      const base = `http://127.0.0.1:${addr.port}`;
      const put = await fetch(`${base}/api/fallback/routing`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${dashboardToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ strategy: 'labcron' }),
      });
      expect(put.status).toBe(200);
      expect(await put.json()).toMatchObject({ strategy: 'labcron' });

      const postChat = (path: string, body: object) => fetch(`${base}${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getUnifiedApiKey()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const chat = await postChat('/v1/chat/completions', { messages: HELLO, max_tokens: 64 });
      expect(chat.status).toBe(200);
      expect(chat.headers.get('x-freellm-routing-strategy')).toBe('labcron:fastest-local');
      expect(await chat.json()).toMatchObject({ model: 'local' });

      const anthropic = await postChat('/v1/messages', {
        messages: [{ role: 'user', content: 'Hola de nuevo' }], max_tokens: 64,
        tools: [{ name: 'lookup', input_schema: { type: 'object' } }],
      });
      expect(anthropic.status).toBe(200);
      expect(anthropic.headers.get('x-freellm-routing-strategy')).toBe('labcron:smartest');
      await anthropic.json();

      const responses = await postChat('/v1/responses', { input: 'Hola desde Responses', tools: [{ type: 'web_search' }] });
      expect(responses.status).toBe(200);
      expect(responses.headers.get('x-freellm-routing-strategy')).toBe('labcron:smartest');
      await responses.json();
    } finally {
      server.close();
    }
  });
});
