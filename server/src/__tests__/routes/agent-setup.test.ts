import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import express from 'express';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { agentSetupRouter } from '../../routes/agent-setup.js';

const { resolveCli, apiKey } = vi.hoisted(() => ({ resolveCli: vi.fn(), apiKey: 'labcron-test-key' }));
vi.mock('node:module', async (importOriginal) => ({
  ...await importOriginal<typeof import('node:module')>(),
  createRequire: () => ({ resolve: resolveCli }),
}));
vi.mock('../../db/index.js', () => ({ getUnifiedApiKey: () => apiKey }));
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  const { promisify } = await import('node:util');
  return {
    ...actual,
    execFile: Object.assign(vi.fn(), { [promisify.custom]: vi.fn(promisify(actual.execFile)) }),
  };
});

const runCli = vi.mocked(promisify(execFile));
const home = mkdtempSync(path.join(tmpdir(), 'labcron-agent-setup-'));
const cli = path.join(home, 'cli.cjs');
const config = path.join(home, 'config.json');
const backup = config + '.bak';
let origin: string;
let server: Server;

beforeAll(async () => {
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
  writeFileSync(config, 'original');
  writeFileSync(cli, `
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const key = process.env.FREELLMAPI_API_KEY;
    const config = path.join(os.homedir(), 'config.json');
    if (process.argv[2] === 'setup-aider') {
      console.error('private CLI error ' + key);
      process.exit(1);
    }
    if (process.argv.includes('--dry-run')) {
      console.log('--- ' + config + '\\n+++ ' + config + '\\n@@ line 1 @@\\n-original\\n+private diff ' + key);
      console.log('Unchanged ' + path.join(os.homedir(), 'other.json') + '\\n');
    } else {
      fs.copyFileSync(config, config + '.bak');
      fs.writeFileSync(config, key);
      console.log('Updated ' + config + '\\nBackup: ' + config + '.bak\\n');
    }
    console.log('Export FREELLMAPI_API_KEY=' + key);
  `);
  resolveCli.mockReturnValue(cli);
  const app = express();
  app.use(express.json());
  app.use('/api/agents/setup', agentSetupRouter);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

function post(body: object, headers: Record<string, string> = {}) {
  return fetch(`${origin}/api/agents/setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

it('reports remote access and refuses to run a command from outside loopback', async () => {
  const headers = { 'X-Forwarded-For': '127.0.0.1, 192.0.2.1' };
  const access = await fetch(`${origin}/api/agents/setup`, { headers });
  expect(await access.json()).toEqual({ local: false });
  expect((await post({ tool: 'claude', action: 'apply' }, headers)).status).toBe(403);
  expect(runCli).not.toHaveBeenCalled();
});

it('accepts exactly the file tools in the catalog except Codex and rejects invalid arguments', async () => {
  const catalog: { id: string; configType: string; command: string }[] = JSON.parse(readFileSync(
    new URL('../../../../client/src/data/agent-tools.json', import.meta.url), 'utf8',
  ));
  const unavailable = () => { throw new Error('CLI unavailable'); };
  resolveCli.mockImplementation(unavailable);
  try {
    for (const tool of catalog) {
      const response = await post({ tool: tool.id });
      if (tool.configType === 'file' && tool.id !== 'codex') {
        expect(response.status, tool.id).toBe(501);
        expect((await response.json()).error).toContain(`npx labcron ${tool.command}`);
      } else {
        expect(response.status, tool.id).toBe(400);
      }
    }
    expect((await post({ tool: 'unknown' })).status).toBe(400);
    expect((await post({ tool: 'claude', action: 'launch' })).status).toBe(400);
    expect(runCli).not.toHaveBeenCalled();
  } finally {
    resolveCli.mockReturnValue(cli);
  }
});

it('previews without writes and applies with a backup, passing the key only in the environment', async () => {
  const details = await post({ tool: 'claude' }, { Host: 'untrusted.example' });
  expect(details.status).toBe(200);
  expect(await details.json()).toEqual({
    ok: true,
    files: [{ path: config, changed: true }, { path: path.join(home, 'other.json'), changed: false }],
    notes: [],
  });
  expect(readFileSync(config, 'utf8')).toBe('original');
  expect(existsSync(backup)).toBe(false);
  expect(resolveCli).toHaveBeenCalledWith('labcron');
  expect(runCli).toHaveBeenLastCalledWith(process.execPath, [cli, 'setup-claude', '--url', origin, '--dry-run'], expect.objectContaining({
    shell: false,
    cwd: tmpdir(),
    timeout: 30_000,
    env: expect.objectContaining({ HOME: home, USERPROFILE: home, FREELLMAPI_API_KEY: apiKey }),
  }));

  const apply = await post({ tool: 'claude', action: 'apply' });
  expect(apply.status).toBe(200);
  expect(await apply.json()).toEqual({
    ok: true,
    files: [{ path: config, changed: true, backupPath: backup }],
    notes: ['Export FREELLMAPI_API_KEY=***'],
  });
  expect(runCli.mock.lastCall?.[1]).toEqual([cli, 'setup-claude', '--url', origin]);
  expect(readFileSync(config, 'utf8')).toBe(apiKey);
  expect(readFileSync(backup, 'utf8')).toBe('original');
});

it('does not return subprocess output on failure', async () => {
  const response = await post({ tool: 'aider' });
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ ok: false, error: 'The Labcron CLI could not complete agent setup.' });
});
