import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { initDb } from '../../db/index.js';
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

const evalMock = vi.hoisted(() => ({
  iniciarEvaluacion: vi.fn<(forzar: boolean) => boolean>(),
  obtenerEstadoEvaluacion: vi.fn(),
}));
vi.mock('../../services/evaluacion-modelos.js', () => evalMock);

describe('Default own-test evaluation routes (T66)', () => {
  beforeEach(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    app = createApp();
    dashToken = mintDashboardToken();
    evalMock.iniciarEvaluacion.mockReset();
    evalMock.obtenerEstadoEvaluacion.mockReset();
  });

  it('starts a pass with 202 and passes forzar through', async () => {
    evalMock.iniciarEvaluacion.mockReturnValue(true);
    const { status, body } = await request('POST', '/api/profiles/default/evaluar', { forzar: true });
    expect(status).toBe(202);
    expect(body).toEqual({ aceptado: true });
    expect(evalMock.iniciarEvaluacion).toHaveBeenCalledWith(true);
  });

  it('answers 409 while a pass is already running', async () => {
    evalMock.iniciarEvaluacion.mockReturnValue(false);
    const { status, body } = await request('POST', '/api/profiles/default/evaluar', {});
    expect(status).toBe(409);
    expect(body.error.message).toBe('Ya hay una evaluación de modelos en curso');
    expect(evalMock.iniciarEvaluacion).toHaveBeenCalledWith(false);
  });

  it('reports progress and omits actual/ultima when absent', async () => {
    evalMock.obtenerEstadoEvaluacion.mockReturnValue({
      corriendo: true, total: 4, hechos: 1, actual: 'Modelo X', errores: ['x'], ultima: null,
    });
    const running = await request('GET', '/api/profiles/default/evaluacion');
    expect(running.status).toBe(200);
    expect(running.body).toEqual({ corriendo: true, total: 4, hechos: 1, actual: 'Modelo X', errores: ['x'] });

    evalMock.obtenerEstadoEvaluacion.mockReturnValue({
      corriendo: false, total: 0, hechos: 0, actual: null, errores: [], ultima: null,
    });
    const idle = await request('GET', '/api/profiles/default/evaluacion');
    expect(idle.body).toEqual({ corriendo: false, total: 0, hechos: 0, errores: [] });
  });
});
