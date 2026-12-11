import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { initDb, getDb } from '../../db/index.js';
import { encrypt } from '../../lib/crypto.js';
import { mintDashboardToken } from '../helpers/auth.js';

let dashToken = '';

async function request(app: Express, method: string, path: string, body?: any) {
  const server = app.listen(0, '127.0.0.1');
  if (!server.listening) await new Promise<void>(resolve => server.once('listening', () => resolve()));
  const addr = server.address() as any;
  const url = `http://127.0.0.1:${addr.port}${path}`;

  const res = await fetch(url, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${dashToken}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => null);
  server.close();
  return { status: res.status, body: data };
}

describe('Keys API — account field (#146)', () => {
  let app: Express;

  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    app = createApp();
    dashToken = mintDashboardToken();
  });

  beforeEach(() => {
    getDb().prepare('DELETE FROM api_keys').run();
  });

  it('POST /api/keys with account stores sanitized account', async () => {
    const { status, body } = await request(app, 'POST', '/api/keys', {
      platform: 'groq',
      key: 'gsk_test123',
      account: '  a@b.com \n',
    });

    expect(status).toBe(201);
    expect(body).not.toHaveProperty('account');
    const list = await request(app, 'GET', '/api/keys');
    expect(list.body.find((k: any) => k.id === body.id).account).toBe('a@b.com');
  });

  it('POST /api/keys without account stores null', async () => {
    const { status, body } = await request(app, 'POST', '/api/keys', {
      platform: 'groq',
      key: 'gsk_test123',
    });

    expect(status).toBe(201);
    const list = await request(app, 'GET', '/api/keys');
    expect(list.body.find((k: any) => k.id === body.id).account).toBeNull();
  });

  it('PATCH with account changes it', async () => {
    const { encrypted, iv, authTag } = encrypt('sk-test');
    const result = getDb().prepare(`
      INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag, status, enabled, account)
      VALUES ('groq', 'test', ?, ?, ?, 'healthy', 1, 'old-account')
    `).run(encrypted, iv, authTag);
    const id = Number(result.lastInsertRowid);

    const patch = await request(app, 'PATCH', `/api/keys/${id}`, { account: 'otra' });
    expect(patch.status).toBe(200);
    expect(patch.body.account).toBe('otra');

    const list = await request(app, 'GET', '/api/keys');
    expect(list.body.find((k: any) => k.id === id).account).toBe('otra');
  });

  it('PATCH with empty account sets null', async () => {
    const { encrypted, iv, authTag } = encrypt('sk-test');
    const result = getDb().prepare(`
      INSERT INTO api_keys (platform, label, encrypted_key, iv, auth_tag, status, enabled, account)
      VALUES ('groq', 'test', ?, ?, ?, 'healthy', 1, 'old-account')
    `).run(encrypted, iv, authTag);
    const id = Number(result.lastInsertRowid);

    const patch = await request(app, 'PATCH', `/api/keys/${id}`, { account: '' });
    expect(patch.status).toBe(200);
    expect(patch.body.account).toBeNull();

    const list = await request(app, 'GET', '/api/keys');
    expect(list.body.find((k: any) => k.id === id).account).toBeNull();
  });

  it('account of 300 characters is truncated to 120', async () => {
    const longAccount = 'a'.repeat(300);
    const { status, body } = await request(app, 'POST', '/api/keys', {
      platform: 'groq',
      key: 'gsk_test123',
      account: longAccount,
    });

    expect(status).toBe(201);
    const list = await request(app, 'GET', '/api/keys');
    expect(list.body.find((k: any) => k.id === body.id).account).toHaveLength(120);
    expect(list.body.find((k: any) => k.id === body.id).account).toBe('a'.repeat(120));
  });

  it('POST /api/keys/custom stores account and preserves it when registering a model by keyId', async () => {
    const created = await request(app, 'POST', '/api/keys/custom', {
      baseUrl: 'http://127.0.0.1:18080/v1',
      apiKey: 'first-secret',
      model: 'first-model',
      account: '  relay@example.com \n',
    });
    expect(created.status).toBe(201);
    expect(created.body).not.toHaveProperty('account');
    const { keyId } = created.body;
    const before = await request(app, 'GET', '/api/keys');
    expect(before.body).toContainEqual(expect.objectContaining({ id: keyId, account: 'relay@example.com' }));

    const registered = await request(app, 'POST', '/api/keys/custom', { keyId, models: ['second-model'] });
    expect(registered.status).toBe(201);
    expect(registered.body).toMatchObject({ keyId, model: 'second-model' });

    const after = await request(app, 'GET', '/api/keys');
    expect(after.body).toContainEqual(expect.objectContaining({ id: keyId, account: 'relay@example.com' }));
  });

  it('POST /api/keys/custom stores the account on a credential added without models', async () => {
    const created = await request(app, 'POST', '/api/keys/custom', {
      baseUrl: 'http://127.0.0.1:18081/v1',
      apiKey: 'first-secret',
      model: 'first-model',
      account: 'first@example.com',
    });
    expect(created.status).toBe(201);

    const added = await request(app, 'POST', '/api/keys/custom', {
      keyId: created.body.keyId,
      apiKey: 'second-secret',
      account: '  second@example.com  ',
    });
    expect(added.status).toBe(201);
    expect(added.body.keyId).not.toBe(created.body.keyId);

    const list = await request(app, 'GET', '/api/keys');
    expect(list.body).toContainEqual(expect.objectContaining({ id: created.body.keyId, account: 'first@example.com' }));
    expect(list.body).toContainEqual(expect.objectContaining({ id: added.body.keyId, account: 'second@example.com' }));
  });

  it('POST /api/keys/custom preserves account when replacing a placeholder credential', async () => {
    const created = await request(app, 'POST', '/api/keys/custom', {
      baseUrl: 'http://127.0.0.1:18082/v1',
      model: 'first-model',
      account: 'local@example.com',
    });
    expect(created.status).toBe(201);
    const { keyId } = created.body;

    const upgraded = await request(app, 'POST', '/api/keys/custom', { keyId, apiKey: 'real-secret', account: '  ' });
    expect(upgraded.status).toBe(200);
    expect(upgraded.body.keyId).toBe(keyId);

    const list = await request(app, 'GET', '/api/keys');
    expect(list.body).toContainEqual(expect.objectContaining({ id: keyId, account: 'local@example.com' }));
  });
});
