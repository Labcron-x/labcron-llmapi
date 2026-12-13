import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { leerConsumo, leerTareas, resumenConsumo } from '../../lib/chat-agente-tareas.js';

describe('chat agente: tareas y consumo', () => {
  it('lee las tareas de fondo con estado, agente, modelo y tokens', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fondo-'));
    const ahora = Date.parse('2026-12-13T20:00:00Z');
    const seg = Math.floor(ahora / 1000);
    const escribir = (n: string, t: string) => fs.writeFileSync(path.join(dir, n), t);
    escribir('labcron-llmapi-T177.inicio', `${seg - 300}\n`);
    escribir('labcron-llmapi-T177.salida', 'Lanzando T177 con labcron (labcron/auto:balanced) desde feat/chat-agente...\nCódigo de salida: 0\n');
    escribir('labcron-llmapi-T177.fin', '0');
    escribir('orquestar-agentes-T9.inicio', `${seg - 60}\n`);
    escribir('orquestar-agentes-T9.salida', 'Lanzando T9 con agy (gemini-3-pro)...\nTrabajando\n');
    escribir('orquestar-agentes-T9.pid', '4242');
    escribir('viejo-T1.inicio', `${seg - 2 * 86400}\n`);
    const consumo = [{ fecha: '2026-12-13T19:58:00Z', repo: 'labcron-llmapi', id: 'T177', agente: 'labcron', entrada: 100, salida: 20, seg: 230 }];
    const tareas = leerTareas(dir, consumo, ahora, pid => pid === 4242);
    expect(tareas.map(t => t.clave)).toEqual(['orquestar-agentes-T9', 'labcron-llmapi-T177']);
    expect(tareas[0]).toMatchObject({ repo: 'orquestar-agentes', id: 'T9', agente: 'agy', modelo: 'gemini-3-pro', base: null, estado: 'corriendo', seg: 60, ultimo: 'Trabajando' });
    expect(tareas[1]).toMatchObject({ repo: 'labcron-llmapi', id: 'T177', agente: 'labcron', base: 'feat/chat-agente', estado: 'ok', codigo: 0, tokens: 120 });
    expect(leerTareas(dir, [], ahora, () => false)[0].estado).toBe('cortada');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('resume el consumo por agente desde una fecha', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'consumo-'));
    const archivo = path.join(dir, 'consumo.jsonl');
    fs.writeFileSync(archivo, [
      JSON.stringify({ fecha: '2026-12-01T00:00:00Z', repo: 'r', id: 'T1', agente: 'agy', entrada: 5, salida: 5, seg: 10 }),
      JSON.stringify({ fecha: '2026-12-13T10:00:00Z', repo: 'r', id: 'T2', agente: 'labcron', entrada: 50, salida: 10, seg: 100 }),
      'roto',
      JSON.stringify({ fecha: '2026-12-13T11:00:00Z', repo: 'r', id: 'T3', agente: 'labcron', entrada: 30, salida: 10, seg: 50 }),
    ].join('\n'));
    const filas = leerConsumo(archivo, Date.parse('2026-12-10T00:00:00Z'));
    expect(filas).toHaveLength(2);
    expect(resumenConsumo(filas, 0)).toEqual([{ agente: 'labcron', tareas: 2, tokens: 100, seg: 150 }]);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});