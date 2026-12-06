import { describe, it, expect, beforeEach } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { initDb, getDb } from '../../db/index.js';
import { encrypt } from '../../lib/crypto.js';
import { mintDashboardToken, isGatedApiPath } from '../helpers/auth.js';

let app: Express;
let dashToken = '';

async function request(method: string, path: string, body?: unknown) {
  const server = app.listen(0, '127.0.0.1');
  if (!server.listening) await new Promise<void>(resolve => server.once('listening', () => resolve()));
  const addr = server.address() as { port: number };
  const res = await fetch(`http://127.0.0.1:${addr.port}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(isGatedApiPath(path) ? { Authorization: `Bearer ${dashToken}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  server.close();
  return { status: res.status, body: data };
}

function defaultProfileId(): number {
  return (getDb().prepare("SELECT id FROM profiles WHERE type = 'default'").get() as { id: number }).id;
}

function reorderPayload() {
  const rows = getDb().prepare(
    'SELECT model_db_id, enabled FROM profile_models WHERE profile_id = ? ORDER BY priority',
  ).all(defaultProfileId()).map((r: { model_db_id: number; enabled: number }) => ({
    modelDbId: r.model_db_id,
    priority: 0,
    enabled: r.enabled === 1,
  }));
  rows.forEach((r, i) => { r.priority = i + 1; });
  // Reverse the order so a manual reorder would be observable if it were applied.
  const reversed = [...rows].reverse();
  reversed.forEach((r, i) => { r.priority = i + 1; });
  return reversed;
}

describe('Default profile ordering guards (T64)', () => {
  beforeEach(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    app = createApp();
    dashToken = mintDashboardToken();
  });

  it('rejects a manual reorder of the Default profile with 409', async () => {
    const profileId = defaultProfileId();
    const payload = reorderPayload();
    const { status, body } = await request('PUT', `/api/profiles/${profileId}/reorder`, payload);
    expect(status).toBe(409);
    expect(body.error.message).toBe('El perfil Default se ordena solo por capacidad');
  });

  it('rejects a manual preset sort of the Default profile with 409', async () => {
    const profileId = defaultProfileId();
    const { status, body } = await request('POST', `/api/profiles/${profileId}/sort/intelligence`, undefined as never);
    expect(status).toBe(409);
    expect(body.error.message).toBe('El perfil Default se ordena solo por capacidad');
  });

  it('lets a custom profile be reordered normally', async () => {
    const created = (await request('POST', '/api/profiles', { name: 'hand-built', empty: true })).body;
    // Give the custom chain two models to swap.
    const [m1row, m2row] = getDb().prepare(
      'SELECT id FROM models ORDER BY id LIMIT 2',
    ).all() as { id: number }[];
    const m1 = m1row.id;
    const m2 = m2row.id;
    getDb().prepare(
      'INSERT INTO profile_models (profile_id, model_db_id, priority, enabled) VALUES (?, ?, 1, 1)',
    ).run(created.id, m1);
    getDb().prepare(
      'INSERT INTO profile_models (profile_id, model_db_id, priority, enabled) VALUES (?, ?, 2, 1)',
    ).run(created.id, m2);

    const { status, body } = await request('PUT', `/api/profiles/${created.id}/reorder`, [
      { modelDbId: m2, priority: 1, enabled: true },
      { modelDbId: m1, priority: 2, enabled: true },
    ]);
    expect(status).toBe(200);
    expect(body.success).toBe(true);

    const order = getDb().prepare(
      'SELECT model_db_id FROM profile_models WHERE profile_id = ? ORDER BY priority',
    ).all(created.id).map((r: { model_db_id: number }) => r.model_db_id);
    expect(order).toEqual([m2, m1]);
  });

  it('flags the Default profile with ordenAutomatico in the listing', async () => {
    const { status, body } = await request('GET', '/api/profiles');
    expect(status).toBe(200);
    const def = body.find((p: { type: string }) => p.type === 'default');
    expect(def.ordenAutomatico).toBe(true);
    const custom = body.find((p: { type: string }) => p.type === 'custom');
    if (custom) expect(custom.ordenAutomatico).toBeUndefined();
  });

  it('attaches a capacity block to each Default model row on read', async () => {
    const profileId = defaultProfileId();
    const { status, body } = await request('GET', `/api/profiles/${profileId}/models`);
    expect(status).toBe(200);
    expect(Array.isArray(body)).toBe(true);
    // A non-empty Default chain carries the optional capacity field on every row.
    if (body.length > 0) {
      const row = body[0];
      expect(row.capacidad).toBeDefined();
      expect(typeof row.capacidad.puntaje).toBe('number');
      expect(row.capacidad.fuentes).toBeDefined();
      expect(row.capacidad).toHaveProperty('estimado');
      expect(row.capacidad).toHaveProperty('nivel');
    }
  });
});
