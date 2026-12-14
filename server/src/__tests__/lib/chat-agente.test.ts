import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { argumentosTurno, entornoTurno, lectorClaude, lectorCodex, pedidoControl, esFaltaDeCuota, modeloLabcron, type Turno } from '../../lib/chat-agente.js';
import {
  aplicarEvento, guardarConversacion, leerConversacion, listarConversaciones, nuevaConversacion, borrarConversacion, mensajeRelevo, type Mensaje,
} from '../../lib/chat-agente-historial.js';

const base: Turno = { motor: 'claude', cwd: 'C:/p', mensaje: 'hola', permitirTodo: false };

describe('chat agente: argumentos y entorno', () => {
  it('claude con modelo, sesión y sin permisos extra', () => {
    expect(argumentosTurno({ ...base, modelo: 'gpt-6.2-sol', sesion: 'abc' }).args).toEqual([
      '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--model', 'gpt-6.2-sol', '--resume', 'abc', '--permission-prompt-tool', 'stdio',
    ]);
    expect(argumentosTurno({ ...base, permitirTodo: true }).args).not.toContain('--dangerously-skip-permissions');
    expect(argumentosTurno({ ...base, permitirTodo: true }).args).toContain('--permission-prompt-tool');
  });
  it('codex retoma con la sesión y lee el mensaje de stdin', () => {
    const { programa, args } = argumentosTurno({ ...base, motor: 'codex', sesion: 't1' });
    expect(programa).toBe('codex');
    expect(args).toEqual(['exec', '--json', '--skip-git-repo-check', '-s', 'workspace-write', '-c', 'approval_policy=never', 'resume', 't1', '-']);
  });
  it('solo el motor router y labcron apuntan Claude Code al router', () => {
    const env = { ANTHROPIC_BASE_URL: 'x', ANTHROPIC_API_KEY: 'k', PATH: 'p' };
    expect(entornoTurno(base, env, { url: 'http://r', clave: 'c' })).toEqual({ PATH: 'p' });
    expect(entornoTurno({ ...base, motor: 'router' }, env, { url: 'http://r', clave: 'c' })).toMatchObject({
      ANTHROPIC_BASE_URL: 'http://r', ANTHROPIC_AUTH_TOKEN: 'c', PATH: 'p',
    });
    expect(entornoTurno({ ...base, motor: 'labcron' }, env, { url: 'http://r', clave: 'c' })).toMatchObject({
      ANTHROPIC_BASE_URL: 'http://r', ANTHROPIC_AUTH_TOKEN: 'c', PATH: 'p',
    });
  });
  it('router automático manda --model auto (elige el router)', () => {
    const { programa, args } = argumentosTurno({ ...base, motor: 'router', modelo: 'auto' });
    expect(programa).toBe('claude');
    expect(args).toEqual(expect.arrayContaining(['--model', 'auto']));
  });
  it('Claude gratis (Labcron) usa el router y el perfil claude-primero si existe', () => {
    expect(modeloLabcron(['balanced', 'claude-primero'])).toBe('auto:claude-primero');
    expect(modeloLabcron(['balanced'])).toBe('auto');
    const env = entornoTurno({ motor: 'labcron', cwd: 'C:/p', mensaje: 'x', permitirTodo: true }, {}, { url: 'http://localhost:3001', clave: 'k' });
    expect(env).toMatchObject({ ANTHROPIC_BASE_URL: 'http://localhost:3001', ANTHROPIC_AUTH_TOKEN: 'k' });
  });
});

describe('chat agente: lectores', () => {
  it('claude: sesión, texto en vivo sin duplicar, herramienta, salida y fin', () => {
    const leer = lectorClaude();
    const l = (o: unknown) => leer(JSON.stringify(o));
    expect(l({ type: 'system', subtype: 'init', session_id: 's1' })).toEqual([{ tipo: 'sesion', id: 's1' }]);
    expect(l({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Ho' } } }))
      .toEqual([{ tipo: 'texto', texto: 'Ho' }]);
    expect(l({ type: 'assistant', message: { content: [{ type: 'text', text: 'Hola' }, { type: 'tool_use', id: 'u1', name: 'Bash', input: { command: 'ls' } }] } }))
      .toEqual([{ tipo: 'herramienta', id: 'u1', nombre: 'Bash', detalle: 'ls' }]);
    expect(l({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'u1', content: [{ type: 'text', text: 'a.txt' }] }] } }))
      .toEqual([{ tipo: 'salida', id: 'u1', texto: 'a.txt', error: false }]);
    expect(l({ type: 'result', subtype: 'success', total_cost_usd: 0.01, usage: { input_tokens: 10, output_tokens: 5 } }))
      .toEqual([{ tipo: 'fin', costo: 0.01, tokens: 15 }]);
    expect(leer('no es json')).toEqual([]);
  });
  it('codex: hilo, comando con salida, mensaje, error de cuota y fin', () => {
    const leer = lectorCodex();
    const l = (o: unknown) => leer(JSON.stringify(o));
    expect(l({ type: 'thread.started', thread_id: 't1' })).toEqual([{ tipo: 'sesion', id: 't1' }]);
    expect(l({ type: 'item.started', item: { id: 'i1', type: 'command_execution', command: 'ls' } }))
      .toEqual([{ tipo: 'herramienta', id: 'i1', nombre: 'comando', detalle: 'ls' }]);
    expect(l({ type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: 'ls', aggregated_output: 'x', exit_code: 1 } }))
      .toEqual([{ tipo: 'salida', id: 'i1', texto: 'x', error: true }]);
    expect(l({ type: 'item.completed', item: { id: 'i2', type: 'agent_message', text: 'Listo' } })).toEqual([{ tipo: 'texto', texto: 'Listo\n' }]);
    expect(l({ type: 'turn.failed', error: { message: 'Quota exceeded.' } })).toEqual([{ tipo: 'error', mensaje: 'Quota exceeded.' }]);
    expect(l({ type: 'turn.completed', usage: { input_tokens: 7, output_tokens: 3 } })).toEqual([{ tipo: 'fin', costo: null, tokens: 10 }]);
  });
});

describe('chat agente: lectores', () => {
  it('reconoce la pregunta de permiso de Claude Code', () => {
    const linea = JSON.stringify({ type: 'control_request', request_id: 'r1', request: { subtype: 'can_use_tool', tool_name: 'Write', display_name: 'Write', input: { file_path: 'a.txt' } } });
    expect(pedidoControl(linea)).toEqual({ id: 'r1', subtipo: 'can_use_tool', herramienta: 'Write', entrada: { file_path: 'a.txt' } });
    expect(pedidoControl(JSON.stringify({ type: 'assistant' }))).toBeUndefined();
  });
});

describe('chat agente: historial', () => {
  it('guarda, lista, aplica eventos y borra', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-agente-'));
    const c = nuevaConversacion('codex', 'C:/p', '  Arregla   el login  ');
    expect(c.titulo).toBe('Arregla el login');
    const m: Mensaje = { rol: 'agente', texto: '', pasos: [], fecha: '' };
    aplicarEvento(c, m, { tipo: 'sesion', id: 't9' });
    aplicarEvento(c, m, { tipo: 'herramienta', id: 'i1', nombre: 'comando', detalle: 'ls' });
    aplicarEvento(c, m, { tipo: 'salida', id: 'i1', texto: 'ok', error: false });
    aplicarEvento(c, m, { tipo: 'texto', texto: 'Hecho' });
    aplicarEvento(c, m, { tipo: 'permiso', id: 'p1', herramienta: 'Write', detalle: 'a.txt' });
    expect(m.permiso).toEqual({ id: 'p1', herramienta: 'Write', detalle: 'a.txt' });
    aplicarEvento(c, m, { tipo: 'permiso-respondido', id: 'p1', aprobado: false, origen: 'telegram' });
    expect(m.permiso).toBeUndefined();
    expect(m.pasos[1]).toMatchObject({ nombre: 'permiso', detalle: 'Write: a.txt', salida: 'rechazado', error: true, origen: 'telegram' });
    c.mensajes.push(m);
    guardarConversacion(c, dir);
    expect(leerConversacion(c.id, dir)).toMatchObject({ sesion: 't9', mensajes: [{ texto: 'Hecho', pasos: [{ salida: 'ok' }, { nombre: 'permiso' }] }] });
    expect(listarConversaciones(dir)).toEqual([expect.objectContaining({ id: c.id, mensajes: 1 })]);
    expect(listarConversaciones(dir)[0]).not.toHaveProperty('sesion');
    expect(leerConversacion('../x', dir)).toBeUndefined();
    expect(borrarConversacion(c.id, dir)).toBe(true);
    expect(listarConversaciones(dir)).toEqual([]);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('chat agente: relevo', () => {
  it('reconoce los errores de cuota', () => {
    expect(esFaltaDeCuota('Quota exceeded. Check your plan and billing details.')).toBe(true);
    expect(esFaltaDeCuota('Claude AI usage limit reached|1797200000')).toBe(true);
    expect(esFaltaDeCuota("You've hit your limit · resets 9pm")).toBe(true);
    expect(esFaltaDeCuota('Error 429: Too Many Requests')).toBe(true);
    expect(esFaltaDeCuota('ENOENT: no such file')).toBe(false);
  });

  it('marca el mensaje sin cuota y arma el relevo con lo último', () => {
    const c = nuevaConversacion('claude', 'C:/p', 'Arregla el login');
    const m: Mensaje = { rol: 'agente', texto: '', pasos: [], fecha: '' };
    aplicarEvento(c, m, { tipo: 'sin-cuota' });
    expect(m.sinCuota).toBe(true);
    c.mensajes.push(
      { rol: 'usuario', texto: 'Arregla el login', pasos: [], fecha: '' },
      { rol: 'agente', texto: 'Lancé T12 con agy.', pasos: [], fecha: '' },
      { rol: 'agente', texto: '', pasos: [], fecha: '', error: 'usage limit', sinCuota: true },
    );
    const texto = mensajeRelevo({ ...c, modelo: 'opus' });
    expect(texto).toContain('otro orquestador (claude · opus)');
    expect(texto).toContain('docs/agentes/ESTADO.md');
    expect(texto.endsWith('[Usuario] Arregla el login\n[Orquestador] Lancé T12 con agy.')).toBe(true);
  });
});

describe('claude con modelo, sesión y sin permisos extra', () => {
  const base: Turno = { motor: 'claude', cwd: 'C:/p', mensaje: 'hola', permitirTodo: false };
  it('agrega --add-dir cuando leerTambien es válido', () => {
    expect(argumentosTurno({ ...base, leerTambien: 'C:/datos/adjuntos' }).args).toContain('--add-dir');
    expect(argumentosTurno({ ...base, leerTambien: 'C:/mis datos/adjuntos' }).args).not.toContain('--add-dir');
  });
});
