import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { initDb, getSetting } from '../../db/index.js';
import { nodeSatisfies, REA_MCP_SETTING } from '../../services/rea-core.js';
import { _resetReaServiceStateForTests } from '../../services/rea.js';
import { mintDashboardToken } from '../helpers/auth.js';

const FAKE_REA = `import fs from 'node:fs';\nconst args = process.argv.slice(2);\nconst cmd = args[0];\nif (cmd === 'doctor') {\n  const id = args[2];\n  console.log(JSON.stringify({ healthy: true, identity: { registrations: [{ client: id, state: 'aligned', config_path: 'config/' + id }] } }));\n} else if (cmd === 'setup') {\n  console.log(JSON.stringify({ ok: true, client: args[2], launcher: ['node', 'rea.mjs', 'mcp'] }));\n} else if (cmd === 'analyze-javascript-application') {\n  console.log(JSON.stringify({ ok: true, path: args[1] }));\n} else {\n  console.error('unknown command');\n  process.exit(1);\n}\n`;

async function request(app: Express, method: string, url: string, token: string, body?: unknown) {
  const server = app.listen(0, '127.0.0.1');
  if (!server.listening) await new Promise<void>(resolve => server.once('listening', () => resolve()));
  const addr = server.address() as { port: number };
  const res = await fetch(`http://127.0.0.1:${addr.port}${url}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await res.text();
  server.close();
  let json: any = null;
  try { json = JSON.parse(raw); } catch { /* empty */ }
  return { status: res.status, body: json };
}

describe('/api/rea', () => {
  let app: Express;
  let token: string;
  let fakeDir: string;
  let originalDir: string | undefined;
  let targetDir: string;

  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    app = createApp();
    token = mintDashboardToken();
    fakeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rea-fake-'));
    fs.mkdirSync(path.join(fakeDir, 'scripts'));
    fs.writeFileSync(path.join(fakeDir, 'package.json'), JSON.stringify({ version: '9.9.9', engines: { node: '>=18.0.0' } }));
    fs.writeFileSync(path.join(fakeDir, 'scripts', 'rea.mjs'), FAKE_REA);
    targetDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rea-app-'));
    originalDir = process.env.LABCRON_REA_DIR;
    process.env.LABCRON_REA_DIR = fakeDir;
    _resetReaServiceStateForTests();
  });

  afterAll(() => {
    if (originalDir === undefined) delete process.env.LABCRON_REA_DIR;
    else process.env.LABCRON_REA_DIR = originalDir;
    fs.rmSync(fakeDir, { recursive: true, force: true });
    fs.rmSync(targetDir, { recursive: true, force: true });
  });

  it('reports status before and after the copy is built', async () => {
    const before = await request(app, 'GET', '/api/rea/status', token);
    expect(before.status).toBe(200);
    expect(before.body.vendored).toBe(true);
    expect(before.body.built).toBe(false);
    expect(before.body.available).toBe(false);
    expect(before.body.version).toBe('9.9.9');

    fs.mkdirSync(path.join(fakeDir, 'dist'));
    const after = await request(app, 'GET', '/api/rea/status', token);
    expect(after.status).toBe(200);
    expect(after.body.built).toBe(true);
    expect(after.body.available).toBe(true);
    expect(after.body.mcp).toMatchObject({ enabled: false, labcronMcpEnabled: false, running: false, tools: 0, error: null });
  });

  it('refuses to build when the copy is missing', async () => {
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rea-empty-'));
    process.env.LABCRON_REA_DIR = emptyDir;
    try {
      const res = await request(app, 'POST', '/api/rea/build', token);
      expect(res.status).toBe(400);
    } finally {
      process.env.LABCRON_REA_DIR = fakeDir;
      fs.rmSync(emptyDir, { recursive: true, force: true });
    }
  });

  it('reads agent status from doctor JSON and runs setup for an agent', async () => {
    const agents = await request(app, 'GET', '/api/rea/agents', token);
    expect(agents.status).toBe(200);
    expect(agents.body).toHaveLength(6);
    expect(agents.body[0]).toMatchObject({ id: 'claude_code', connected: true, detail: 'config/claude_code' });

    const connect = await request(app, 'POST', '/api/rea/agents/codex/connect', token);
    expect(connect.status).toBe(200);
    expect(connect.body.ok).toBe(true);
    expect(connect.body.output.client).toBe('codex');

    const invalid = await request(app, 'POST', '/api/rea/agents/foo/connect', token);
    expect(invalid.status).toBe(400);
  });

  it('validates analyze paths and runs a valid directory', async () => {
    const relative = await request(app, 'POST', '/api/rea/analyze', token, { path: 'relative/path' });
    expect(relative.status).toBe(400);

    const missing = await request(app, 'POST', '/api/rea/analyze', token, { path: path.join(targetDir, 'missing') });
    expect(missing.status).toBe(400);

    const ok = await request(app, 'POST', '/api/rea/analyze', token, { path: targetDir });
    expect(ok.status).toBe(200);
    expect(ok.body.ok).toBe(true);
    expect(ok.body.result.path).toBe(targetDir);
    expect(ok.body.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('stores and reads the REA MCP toggle', async () => {
    const put = await request(app, 'PUT', '/api/rea/mcp', token, { enabled: true });
    expect(put.status).toBe(200);
    expect(put.body).toEqual({ enabled: true });
    expect(getSetting(REA_MCP_SETTING)).toBe('1');

    const get = await request(app, 'GET', '/api/rea/mcp', token);
    expect(get.body).toEqual({ enabled: true });

    const invalid = await request(app, 'PUT', '/api/rea/mcp', token, { enabled: 'yes' });
    expect(invalid.status).toBe(400);
  });

  it('requires a dashboard session', async () => {
    const server = app.listen(0, '127.0.0.1');
    if (!server.listening) await new Promise<void>(resolve => server.once('listening', () => resolve()));
    const addr = server.address() as { port: number };
    const res = await fetch(`http://127.0.0.1:${addr.port}/api/rea/status`);
    server.close();
    expect(res.status).toBe(401);
  });
});

describe('rea-core nodeSatisfies', () => {
  const range = '^22.23.4 || ^24.22.1 || >=26.12.1';
  it.each([
    ['24.19.0', false],
    ['24.23.0', true],
    ['25.0.0', false],
    ['26.12.1', true],
  ])('matches %s → %s', (version, expected) => {
    expect(nodeSatisfies(range, version)).toBe(expected);
  });
});
