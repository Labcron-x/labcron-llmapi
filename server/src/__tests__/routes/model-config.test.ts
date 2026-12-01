import { once } from 'node:events';
import { expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { getDb, initDb } from '../../db/index.js';
import { encrypt } from '../../lib/crypto.js';
import { getProvider } from '../../providers/index.js';
import { mintDashboardToken } from '../helpers/auth.js';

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
