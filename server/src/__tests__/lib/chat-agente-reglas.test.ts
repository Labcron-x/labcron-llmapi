import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decidir, guardarReglas, leerRegistro, leerReglas, registrar, validarReglas } from '../../lib/chat-agente-reglas.js';

describe('chat agente: reglas y registro', () => {
  it('decide: bloqueado gana, luego permitir todo, luego autoaprobadas', () => {
    const reglas = { autoAprobar: ['Read', 'Grep'], bloquear: ['git push --force', 'WebFetch'] };
    expect(decidir(reglas, 'Bash', { command: 'git push --force origin main' }, true)).toBe('rechazar');
    expect(decidir(reglas, 'Bash', { command: 'GIT PUSH --FORCE' }, false)).toBe('rechazar');
    expect(decidir(reglas, 'WebFetch', { url: 'x' }, true)).toBe('rechazar');
    expect(decidir(reglas, 'Read', { file_path: 'a' }, false)).toBe('aprobar');
    expect(decidir(reglas, 'Write', { file_path: 'a' }, true)).toBe('aprobar');
    expect(decidir(reglas, 'Write', { file_path: 'a' }, false)).toBe('preguntar');
  });

  it('valida, guarda y lee las reglas por carpeta', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reglas-'));
    expect(validarReglas({ autoAprobar: [' Read ', 'Read'], bloquear: [] })).toEqual({ autoAprobar: ['Read'], bloquear: [] });
    expect(validarReglas({ autoAprobar: [''], bloquear: [] })).toBeUndefined();
    expect(validarReglas({ autoAprobar: 'Read', bloquear: [] })).toBeUndefined();
    guardarReglas('C:/p/demo', { autoAprobar: ['Read'], bloquear: ['rm -rf'] }, dir);
    expect(leerReglas('C:/p/demo', dir)).toEqual({ autoAprobar: ['Read'], bloquear: ['rm -rf'] });
    expect(leerReglas('C:/p/otro', dir)).toEqual({ autoAprobar: [], bloquear: [] });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('registra y lee del más nuevo al más viejo, filtrando por carpeta', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'registro-'));
    const base = { conversacion: 'c1', titulo: 'Login', motor: 'claude' as const };
    registrar({ ...base, cwd: 'C:/p/a', tipo: 'turno-inicio', detalle: 'hola' }, dir);
    registrar({ ...base, cwd: 'C:/p/b', tipo: 'herramienta', detalle: 'Bash: ls' }, dir);
    registrar({ ...base, cwd: 'C:/p/a', tipo: 'permiso', detalle: 'Write: x', aprobado: false, origen: 'regla' }, dir);
    expect(leerRegistro({}, dir).map(e => e.tipo)).toEqual(['permiso', 'herramienta', 'turno-inicio']);
    expect(leerRegistro({ cwd: 'C:/p/a' }, dir).map(e => e.detalle)).toEqual(['Write: x', 'hola']);
    expect(leerRegistro({ limite: 1 }, dir)).toHaveLength(1);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});