import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

type ModeloLocal = {
  id: string;
  nombre: string;
  familia: string;
  descripcion: { es: string; en: string };
  tamanoMb: number;
  ramMinMb: number;
  contexto: number;
  vision: boolean;
  herramientas: boolean;
  licencia: string;
};

type Catalogo = { version: number; modelos: ModeloLocal[] };

const dir = dirname(fileURLToPath(import.meta.url));
const catalogo = JSON.parse(
  readFileSync(join(dir, '../../data/modelos-locales.json'), 'utf-8'),
) as Catalogo;

describe('modelos-locales.json', () => {
  it('cumple el esquema', () => {
    expect(catalogo.version).toBe(1);
    expect(Array.isArray(catalogo.modelos)).toBe(true);
    for (const m of catalogo.modelos) {
      expect(typeof m.id).toBe('string');
      expect(typeof m.nombre).toBe('string');
      expect(typeof m.familia).toBe('string');
      expect(typeof m.descripcion.es).toBe('string');
      expect(typeof m.descripcion.en).toBe('string');
      expect(typeof m.tamanoMb).toBe('number');
      expect(typeof m.ramMinMb).toBe('number');
      expect(typeof m.contexto).toBe('number');
      expect(typeof m.vision).toBe('boolean');
      expect(typeof m.herramientas).toBe('boolean');
      expect(typeof m.licencia).toBe('string');
    }
  });

  it('tiene entre 12 y 16 modelos', () => {
    expect(catalogo.modelos.length).toBeGreaterThanOrEqual(12);
    expect(catalogo.modelos.length).toBeLessThanOrEqual(16);
  });

  it('ids únicos con formato usuario/repo:QUANT', () => {
    const re = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+:[A-Za-z0-9._-]+$/;
    const ids = catalogo.modelos.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(re);
    }
  });

  it('ramMinMb === Math.ceil(tamanoMb * 1.2) + 1024', () => {
    for (const m of catalogo.modelos) {
      expect(m.ramMinMb).toBe(Math.ceil(m.tamanoMb * 1.2) + 1024);
    }
  });

  it('descripciones de 90 caracteres o menos', () => {
    for (const m of catalogo.modelos) {
      expect(m.descripcion.es.length).toBeLessThanOrEqual(90);
      expect(m.descripcion.en.length).toBeLessThanOrEqual(90);
    }
  });

  it('tiene al menos uno de programación y dos con visión', () => {
    const programacion = catalogo.modelos.filter((m) =>
      /coder|code/i.test(m.id + m.nombre),
    );
    const vision = catalogo.modelos.filter((m) => m.vision);
    expect(programacion.length).toBeGreaterThanOrEqual(1);
    expect(vision.length).toBeGreaterThanOrEqual(2);
  });
});
