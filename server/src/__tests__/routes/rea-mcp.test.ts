import { promises as fs } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getUnifiedApiKey, initDb, setSetting } from '../../db/index.js';
import { MCP_ENABLED_SETTING, mcpRouter } from '../../routes/mcp.js';
import { getReaMcpState, REA_MCP_SETTING } from '../../services/rea-core.js';
import { stopReaMcp } from '../../services/rea-mcp.js';

const fixture = `
import { createInterface } from 'node:readline';
if (process.argv[2] !== 'mcp') process.exit(1);

const send = msg => console.log(JSON.stringify({ jsonrpc: '2.0', ...msg }));
const inputSchema = { type: 'object' };
let initialized = false;
let updated = false;
let refreshId;
let waitingId;
let cancelled = false;

createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params, error } = JSON.parse(line);
  const reply = result => send({ id, result });
  if (method === 'initialize' && params.clientInfo.name === 'labcron' && params.protocolVersion === '2025-06-18') {
    reply({ protocolVersion: params.protocolVersion, capabilities: { tools: { listChanged: true } } });
  } else if (method === 'notifications/initialized') {
    initialized = true;
  } else if (method === 'tools/list' && initialized) {
    if (params?.cursor === 'second') {
      reply({ tools: [{ name: 'control', inputSchema }] });
    } else {
      reply({ tools: [{
        name: 'eco', title: 'Eco', description: updated ? 'Eco actualizado' : 'Devuelve los argumentos',
        inputSchema, outputSchema: { type: 'object' }, annotations: { readOnlyHint: true },
      }], nextCursor: 'second' });
    }
  } else if (method === 'tools/call' && params.name === 'eco') {
    const args = params.arguments;
    setTimeout(() => reply({
      content: [{ type: 'text', text: args.text }], structuredContent: args, isError: args.fail ?? false,
    }), args.delay ?? 0);
  } else if (method === 'tools/call' && params.name === 'control') {
    switch (params.arguments.action) {
      case 'refresh':
        refreshId = id;
        send({ id, method: 'roots/list' });
        break;
      case 'wait':
        waitingId = id;
        break;
      case 'status':
        reply({ content: [], structuredContent: { cancelled } });
        break;
      case 'die':
        process.stderr.write('discard-this-' + 'x'.repeat(4100) + ' fake stderr', () => process.exit(23));
        break;
    }
  } else if (error?.code === -32601 && id === refreshId) {
    updated = true;
    send({ method: 'notifications/tools/list_changed' });
    reply({ content: [] });
  } else if (method === 'notifications/cancelled' && params.requestId === waitingId) {
    cancelled = true;
    send({ id: waitingId, result: { content: [] } });
  }
});
`;

let dir: string;
let server: Server;
let url: string;

async function rpc(method: string, params?: object, headers?: Record<string, string>) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getUnifiedApiKey()}`, ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  expect(response.status).toBe(200);
  return response.json();
}

async function listedTools(headers?: Record<string, string>): Promise<Array<{ name: string; description?: string }>> {
  return (await rpc('tools/list', undefined, headers)).result.tools;
}

async function control(action: string) {
  return (await rpc('tools/call', { name: 'rea__control', arguments: { action } })).result;
}

describe('REA tools on /mcp', () => {
  beforeAll(async () => {
    dir = await fs.mkdtemp(join(await fs.realpath(tmpdir()), 'labcron-rea-mcp-'));
    await fs.mkdir(join(dir, 'dist'));
    await fs.mkdir(join(dir, 'scripts'));
    await fs.writeFile(join(dir, 'package.json'), JSON.stringify({ engines: { node: '>=18' } }));
    await fs.writeFile(join(dir, 'scripts', 'rea.mjs'), fixture);
    vi.stubEnv('LABCRON_REA_DIR', dir);
    vi.stubEnv('LABCRON_REA_MCP_TIMEOUT_MS', '2000');
    vi.stubEnv('ENCRYPTION_KEY', '0'.repeat(64));
    initDb(':memory:');
    setSetting(MCP_ENABLED_SETTING, '1');
    const app = express();
    app.use(express.json());
    app.use('/mcp', (req, _res, next) => {
      if (req.headers['x-test-nonlocal']) {
        Object.defineProperty(req.socket, 'remoteAddress', { value: '192.0.2.1', configurable: true });
      } else {
        delete (req.socket as { remoteAddress?: string }).remoteAddress;
      }
      next();
    }, mcpRouter);
    server = app.listen(0, '127.0.0.1');
    if (!server.listening) await new Promise<void>(resolve => server.once('listening', resolve));
    url = `http://127.0.0.1:${(server.address() as { port: number }).port}/mcp`;
  });

  afterAll(async () => {
    stopReaMcp();
    vi.unstubAllEnvs();
    if (server) await new Promise<void>(resolve => server.close(() => resolve()));
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  });

  it('exposes only enabled, available, direct loopback REA tools and relays their results', async () => {
    const args = { text: '¡Eco!\n', delay: 40 };
    const call = { name: 'rea__eco', arguments: args };
    const disabled = {
      content: [{ type: 'text', text: 'Las herramientas de REA no están activas en este router.' }],
      isError: true,
    };
    setSetting(REA_MCP_SETTING, '0');
    const native = await listedTools();
    expect(native.map(tool => tool.name)).toContain('healthcheck');
    expect(native.some(tool => tool.name.startsWith('rea__'))).toBe(false);
    expect((await rpc('tools/call', call)).result).toEqual(disabled);

    setSetting(REA_MCP_SETTING, '1');
    vi.stubEnv('LABCRON_REA_DIR', join(dir, 'missing'));
    expect(await listedTools()).toEqual(native);
    expect((await rpc('tools/call', call)).result).toEqual(disabled);
    vi.stubEnv('LABCRON_REA_DIR', dir);
    expect((await rpc('initialize')).result.instructions).toContain('rea__*');
    expect(getReaMcpState().running).toBe(false);

    const [tools, echo, failedEcho] = await Promise.all([
      listedTools(),
      rpc('tools/call', call),
      rpc('tools/call', { name: 'rea__eco', arguments: { text: 'error nativo de REA', fail: true } }),
    ]);
    expect(tools).toEqual([...native, {
      name: 'rea__eco', title: 'Eco', description: '[REA] Devuelve los argumentos',
      inputSchema: { type: 'object' }, outputSchema: { type: 'object' }, annotations: { readOnlyHint: true },
    }, {
      name: 'rea__control', description: '[REA] ', inputSchema: { type: 'object' },
    }]);
    expect(echo.result).toEqual({ content: [{ type: 'text', text: args.text }], structuredContent: args, isError: false });
    expect(failedEcho.result).toEqual({
      content: [{ type: 'text', text: 'error nativo de REA' }],
      structuredContent: { text: 'error nativo de REA', fail: true }, isError: true,
    });
    expect(getReaMcpState()).toEqual({ running: true, tools: 2, error: null });

    for (const headers of [{ 'X-Test-Nonlocal': '1' }, { 'X-Forwarded-For': '' }, { Forwarded: 'for=127.0.0.1' }]) {
      expect(await listedTools(headers)).toEqual(native);
      expect((await rpc('tools/call', call, headers)).result).toEqual(disabled);
    }

    expect(await control('refresh')).toEqual({ content: [] });
    await expect.poll(async () => (await listedTools()).find(tool => tool.name === 'rea__eco')?.description)
      .toBe('[REA] Eco actualizado');

    setSetting(REA_MCP_SETTING, '0');
    await rpc('ping');
    expect(getReaMcpState()).toEqual({ running: false, tools: 0, error: null });
  });

  it('cancels expired calls and restarts after the child exits', async () => {
    setSetting(REA_MCP_SETTING, '1');
    await listedTools();
    vi.stubEnv('LABCRON_REA_MCP_TIMEOUT_MS', '100');
    try {
      expect(await control('wait')).toEqual({
        content: [{ type: 'text', text: expect.stringMatching(/Plazo de REA agotado.*100 ms/) }], isError: true,
      });
    } finally {
      vi.stubEnv('LABCRON_REA_MCP_TIMEOUT_MS', '2000');
    }
    expect((await control('status')).structuredContent).toEqual({ cancelled: true });

    const dead = await control('die');
    expect(dead.isError).toBe(true);
    expect(dead.content[0].text).toContain('código 23');
    const state = getReaMcpState();
    expect(state).toEqual({ running: false, tools: 0, error: dead.content[0].text });
    expect(state.error?.split('\n').at(-1)).toHaveLength(4000);
    expect(state.error).toMatch(/fake stderr$/);
    expect((await control('status')).structuredContent).toEqual({ cancelled: false });
    expect(getReaMcpState()).toEqual({ running: true, tools: 2, error: null });
  });
});
