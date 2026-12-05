import { once } from 'node:events';
import { expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { getDb, initDb } from '../../db/index.js';
import { encrypt } from '../../lib/crypto.js';
import { getProvider } from '../../providers/index.js';
import { mintDashboardToken } from '../helpers/auth.js';

it('returns the latest successful response and prefers the served model when present', async () => {
  vi.stubEnv('ENCRYPTION_KEY', '0'.repeat(64));
  initDb(':memory:');
  const server = createApp().listen(0, '127.0.0.1');

  try {
    await once(server, 'listening');
    const { port } = server.address() as { port: number };
    const url = `http://127.0.0.1:${port}/api/model-config/last-response`;
    const headers = { Authorization: `Bearer ${mintDashboardToken()}` };
    const latest = async () => {
      const response = await fetch(url, { headers });
      expect(response.status).toBe(200);
      return response.json();
    };
    const insert = getDb().prepare(`
      INSERT INTO requests (platform, model_id, status, created_at, served_model)
      VALUES (?, 'configured-model', ?, ?, ?)
    `);

    expect((await fetch(url)).status).toBe(401);
    expect(await latest()).toEqual({ lastResponse: null });
    insert.run('groq', 'error', '2026-10-04 00:00:02', null);
    expect(await latest()).toEqual({ lastResponse: null });
    const timestamp = '2026-10-04 00:00:01';
    const createdAt = '2026-10-04T00:00:01.000Z';
    insert.run('groq', 'success', timestamp, null);
    expect(await latest()).toEqual({ lastResponse: { platform: 'groq', modelId: 'configured-model', createdAt, keyLabel: null } });
    insert.run('cerebras', 'success', timestamp, 'served-model');
    expect(await latest()).toEqual({ lastResponse: { platform: 'cerebras', modelId: 'served-model', createdAt, keyLabel: null } });
  } finally {
    server.close();
    vi.unstubAllEnvs();
  }
});

it('reads dated performance by provider, served model and key without counting traced retries twice', async () => {
  vi.stubEnv('ENCRYPTION_KEY', '0'.repeat(64));
  initDb(':memory:');
  const db = getDb();
  const server = createApp().listen(0, '127.0.0.1');

  try {
    await once(server, 'listening');
    const { port } = server.address() as { port: number };
    const url = `http://127.0.0.1:${port}/api/model-config/performance`;
    const headers = { Authorization: `Bearer ${mintDashboardToken()}` };
    const insert = db.prepare(`
      INSERT INTO requests (platform, model_id, key_id, status, input_tokens, output_tokens, latency_ms, created_at, served_model, error)
      VALUES ('groq', 'llama-3.1-8b-instant', ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insert.run(null, 'success', 1, 1, 40, '2026-10-03 23:59:59', null, null);
    insert.run(1, 'error', 100, 0, 500, '2026-10-04 00:00:00', null, null);
    for (const error of [
      'API error 429: Resource has been exhausted',
      'You exceeded your current quota',
      'API error 503: This model is currently experiencing high demand',
      'The operation was aborted (google, chat, 60s)',
      'fallback time budget expired',
      'API error 404: This model is no longer available',
      'API error 401: Invalid API key',
      'empty completion',
      'Unexpected upstream response',
    ]) {
      insert.run(1, 'error', 0, 0, 500, '2026-10-04 00:00:00', null, error);
    }
    const terminal = insert.run(2, 'success', 1_000_000, 500_000, 900, '2026-10-04 00:00:01', 'llama-3.3-70b-versatile', null);
    insert.run(2, 'success', 500, 100, 220, '2026-10-04 23:59:59', 'llama-3.3-70b-versatile', 'empty completion');
    insert.run(2, 'canceled', 0, 0, 200, '2026-10-04 10:00:00', null, 'fallback time budget expired');
    insert.run(1, 'error', 1, 1, 60, '2026-10-05 00:00:00', null, 'empty completion');
    db.prepare(`
      INSERT INTO request_attempts (request_id, ordinal, platform, model_id, key_ordinal, outcome, duration_ms)
      VALUES (?, 0, 'groq', 'llama-3.1-8b-instant', 1, 'timeout', 500),
             (?, 1, 'groq', 'llama-3.1-8b-instant', 2, 'ok', 130)
    `).run(terminal.lastInsertRowid, terminal.lastInsertRowid);

    expect((await fetch(url)).status).toBe(401);
    for (const params of ['from=2026-02-31', 'from=2026-10-05&to=2026-10-04', 'from=2026-10-04&from=2026-10-05']) {
      expect((await fetch(`${url}?${params}`, { headers })).status).toBe(400);
    }
    const response = await fetch(`${url}?from=2026-10-04&to=2026-10-04`, { headers });
    expect(response.status).toBe(200);
    const groups = await response.json();
    expect(groups).toHaveLength(2);
    expect(groups).toEqual(expect.arrayContaining([
      {
        platform: 'groq', modelId: 'llama-3.1-8b-instant', keyId: 1,
        price: { input: 0.02, output: 0.03 }, successes: 0, failures: 10,
        failureReasons: { quota: 2, overloaded: 1, timeout: 2, retired: 1, auth: 1, empty: 1, other: 2 },
        inputTokens: 100, outputTokens: 0, latencies: [],
      },
      {
        platform: 'groq', modelId: 'llama-3.3-70b-versatile', keyId: 2,
        price: { input: 0.10, output: 0.32 }, successes: 2, failures: 0,
        failureReasons: {},
        inputTokens: 1_000_500, outputTokens: 500_100, latencies: expect.arrayContaining([[130, 1], [220, 1]]),
      },
    ]));
  } finally {
    server.close();
    vi.unstubAllEnvs();
  }
});

it('lists the authenticated catalog and exposes two template credentials through /api/keys', async () => {
  vi.stubEnv('ENCRYPTION_KEY', '0'.repeat(64));
  initDb(':memory:');
  const token = mintDashboardToken();
  const server = createApp().listen(0, '127.0.0.1');

  try {
    await once(server, 'listening');
    const address = server.address() as { port: number };
    const origin = `http://127.0.0.1:${address.port}`;
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    expect((await fetch(`${origin}/api/model-config`)).status).toBe(401);

    const response = await fetch(`${origin}/api/model-config`, { headers });
    expect(response.status).toBe(200);
    const templates = await response.json() as { id: string; name: string; baseUrl: string; models: { id: string }[] }[];
    expect(templates.map(template => template.id)).toEqual(['openai', 'anthropic', 'deepseek', 'xai', 'moonshot', 'zhipu', 'google']);
    const { baseUrl, name, models } = templates[0]!;

    const addKey = (apiKey: string, modelIds?: string[]) => fetch(`${origin}/api/keys/custom`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ baseUrl, apiKey, label: name, models: modelIds }),
    });
    const first = await addKey('example-template-credential-first', models.map(model => model.id));
    const second = await addKey('example-template-credential-second');
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    const { keyId: firstId } = await first.json() as { keyId: number };
    const { keyId: secondId } = await second.json() as { keyId: number };

    const keys = await fetch(`${origin}/api/keys`, { headers });
    expect(keys.status).toBe(200);
    const saved = (await keys.json() as { id: number; baseUrl: string }[]).filter(key => key.baseUrl === baseUrl);
    expect(saved).toHaveLength(2);
    expect(saved).toEqual(expect.arrayContaining([firstId, secondId].map(id => expect.objectContaining({
      id, platform: 'custom', label: name, enabled: true, status: 'unknown',
      models: expect.arrayContaining(models.map(model => expect.objectContaining({ modelId: model.id }))),
    }))));
    expect(JSON.stringify(saved)).not.toContain('example-template-credential');
  } finally {
    server.close();
    vi.unstubAllEnvs();
  }
});

it('shares the ordered editor chain with Fallback and serves its alias with a client key', async () => {
  vi.stubEnv('ENCRYPTION_KEY', '0'.repeat(64));
  initDb(':memory:');
  const db = getDb();
  const token = mintDashboardToken();
  const server = createApp().listen(0, '127.0.0.1');

  try {
    await once(server, 'listening');
    const { port } = server.address() as { port: number };
    const request = (path: string, method = 'GET', body?: object, key = token) => fetch(`http://127.0.0.1:${port}${path}`, {
      method, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    const ordered = ['groq', 'cerebras'].map((platform, index) => {
      const { encrypted, iv, authTag } = encrypt(`fixture-${platform}`);
      db.prepare(`INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag, status, enabled)
        VALUES (?, ?, ?, ?, ?, 'healthy', 1)`).run(platform, platform, encrypted, iv, authTag);
      const result = db.prepare(`INSERT INTO models (platform, model_id, display_name, intelligence_rank, speed_rank, context_window, enabled)
        VALUES (?, ?, ?, 1, 1, 128000, 1)`).run(platform, `example-${platform}`, platform);
      return { modelDbId: Number(result.lastInsertRowid), priority: index + 1, enabled: true };
    });
    const created = await request('/api/profiles', 'POST', { name: 'programador', empty: true });
    expect(created.status).toBe(201);
    const { id } = await created.json() as { id: number };
    expect((await request(`/api/profiles/${id}`, 'PUT', { routing_strategy: 'priority' })).status).toBe(200);
    expect((await request(`/api/fallback?profile=${id}`, 'PUT', ordered)).status).toBe(200);
    expect(await (await request('/api/profiles')).json()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id, name: 'programador' }),
    ]));
    expect((await request('/api/profiles/active', 'POST', { profileId: id })).status).toBe(200);
    const fallback = await (await request('/api/fallback')).json() as { enabled: boolean }[];
    expect(fallback.filter(row => row.enabled)).toEqual(ordered.map(row => expect.objectContaining(row)));

    const client = await request('/api/client-profiles', 'POST', { name: 'Persona de prueba' });
    expect(client.status).toBe(201);
    const { key } = await client.json() as { key: string };
    const upstream = vi.spyOn(getProvider('groq')!, 'chatCompletion').mockResolvedValue({
      id: 'test', object: 'chat.completion', created: 1, model: 'example-groq',
      choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
    });
    const secondary = vi.spyOn(getProvider('cerebras')!, 'chatCompletion').mockRejectedValue(new Error('Unexpected secondary provider call'));
    const messages = [{ role: 'user', content: 'hello' }];
    const response = await request('/v1/chat/completions', 'POST', { model: 'auto:programador', messages }, key);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ choices: [{ message: { content: 'ok' } }] });
    expect(upstream.mock.calls[0]?.[2]).toBe('example-groq');
    expect(secondary).not.toHaveBeenCalled();
    expect((await request('/v1/chat/completions', 'POST', { model: 'programador', messages }, key)).status).toBe(404);
  } finally {
    server.close();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  }
});
