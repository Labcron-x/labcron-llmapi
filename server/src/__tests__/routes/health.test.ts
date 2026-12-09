import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initDb } from '../../db/index.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { healthRouter } from '../../routes/health.js';
import { mintDashboardToken } from '../helpers/auth.js';
import { resetEgressVerdicts, resetEgressCountry, listEgressVerdicts } from '../../services/egress-availability.js';
import * as egressModule from '../../services/egress-availability.js';

describe('GET /api/health/egress', () => {
  let server: Server;
  let url: string;
  let token: string;

  beforeAll(async () => {
    vi.stubEnv('ENCRYPTION_KEY', '0'.repeat(64));
    initDb(':memory:');
    token = mintDashboardToken();
    const app = express();
    app.use(express.json());
    app.use('/api/health', requireAuth, healthRouter);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => server.once('listening', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve()));
    vi.unstubAllEnvs();
  });

  const get = (path: string) =>
    fetch(`${url}/api/health${path}`, { headers: { Authorization: `Bearer ${token}` } });

  beforeEach(() => {
    resetEgressVerdicts();
    resetEgressCountry();
    vi.restoreAllMocks();
  });

  it('returns country, checkedAtMs and verdicts', async () => {
    vi.spyOn(egressModule, 'detectEgressCountry').mockResolvedValue(null);
    vi.spyOn(egressModule, 'getEgressCountry').mockReturnValue({ country: null, checkedAtMs: null });

    const res = await get('/egress');
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body).toHaveProperty('country');
    expect(body).toHaveProperty('checkedAtMs');
    expect(body).toHaveProperty('verdicts');
    expect(Array.isArray(body.verdicts)).toBe(true);
  });

  it('detects country when not cached', async () => {
    vi.spyOn(egressModule, 'detectEgressCountry').mockResolvedValue('DE');
    vi.spyOn(egressModule, 'getEgressCountry').mockReturnValue({ country: 'DE', checkedAtMs: Date.now() });

    const res = await get('/egress');
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.country).toBe('DE');
  });
});

import * as modelProbeModule from '../../services/model-probe.js';

describe('POST /api/health/egress/probe', () => {
  let server: Server;
  let url: string;
  let token: string;

  beforeAll(async () => {
    vi.stubEnv('ENCRYPTION_KEY', '0'.repeat(64));
    initDb(':memory:');
    token = mintDashboardToken();
    const app = express();
    app.use(express.json());
    app.use('/api/health', requireAuth, healthRouter);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => server.once('listening', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve()));
    vi.unstubAllEnvs();
  });

  const post = (path: string) =>
    fetch(`${url}/api/health${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });

  beforeEach(() => {
    resetEgressVerdicts();
    resetEgressCountry();
    vi.restoreAllMocks();
  });

  it('runs probe and returns verdicts', async () => {
    vi.spyOn(modelProbeModule, 'runModelProbePass').mockResolvedValue({ probed: [], outcomes: [] });
    vi.spyOn(egressModule, 'getEgressCountry').mockReturnValue({ country: 'US', checkedAtMs: Date.now() });

    const res = await post('/egress/probe');
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body).toHaveProperty('country');
    expect(body).toHaveProperty('checkedAtMs');
    expect(body).toHaveProperty('verdicts');
    expect(body.verdicts).toEqual(listEgressVerdicts());
  });
});