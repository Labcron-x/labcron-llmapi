import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { agregar, combinar, crearProyecto, leerLista, NOMBRE_PROYECTO, quitar } from '../../lib/proyectos-agente.js';

describe('proyectos del chat agente', () => {
  it('agrega, quita y combina sin repetir ni mostrar las ocultas', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proy-'));
    const a = fs.mkdtempSync(path.join(os.tmpdir(), 'a-'));
    const b = fs.mkdtempSync(path.join(os.tmpdir(), 'b-'));
    agregar(a, dir);
    expect(combinar([b, a], leerLista(dir))).toEqual([path.resolve(a), b]);
    quitar(b, dir);
    expect(combinar([b, a], leerLista(dir))).toEqual([path.resolve(a)]);
    agregar(b, dir);
    expect(combinar([b, a], leerLista(dir))).toEqual([path.resolve(b), path.resolve(a)]);
    expect(combinar(['C:/no/existe'], { extra: [], ocultos: [] })).toEqual([]);
    for (const d of [dir, a, b]) fs.rmSync(d, { recursive: true, force: true });
  });

  it('valida nombres y crea el proyecto en ~/proyectos', () => {
    expect(NOMBRE_PROYECTO.test('Mi tienda 2')).toBe(true);
    expect(NOMBRE_PROYECTO.test('..')).toBe(false);
    expect(NOMBRE_PROYECTO.test('a/b')).toBe(false);
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-'));
    const r = crearProyecto(home, 'Mi tienda');
    expect(r).toEqual({ carpeta: path.join(home, 'proyectos', 'Mi tienda') });
    expect(fs.existsSync(path.join(home, 'proyectos', 'Mi tienda', 'README.md'))).toBe(true);
    expect(crearProyecto(home, 'Mi tienda')).toHaveProperty('error');
    fs.rmSync(home, { recursive: true, force: true });
  });
});