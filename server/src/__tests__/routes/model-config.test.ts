import { once } from 'node:events';
import { expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { initDb } from '../../db/index.js';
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
