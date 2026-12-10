import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

type ModeloLocal = {
  id: string;
  version?: string;
  nombre: string;
  familia: string;
  descripcion: { es: string; en: string };
  tamanoMb: number;
  ramMinMb: number;
  contexto: number;
  vision: boolean;
  herramientas: boolean;
  licencia: string;
  fuente?: string;
  destacado?: boolean;
  moe?: boolean;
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

  it('tiene entre 12 y 16 modelos base y las 15 entradas de Unsloth', () => {
    const base = catalogo.modelos.filter((m) => !m.fuente);
    const unsloth = catalogo.modelos.filter((m) => m.fuente === 'unsloth');
    expect(base.length).toBeGreaterThanOrEqual(12);
    expect(base.length).toBeLessThanOrEqual(16);
    expect(unsloth).toHaveLength(15);
  });

  it('ids únicos con formato usuario/repo:QUANT', () => {
    const re = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+:[A-Za-z0-9._-]+$/;
    const ids = catalogo.modelos.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(re);
      expect(id).not.toMatch(/:UD-/i);
    }
  });

  it('ramMinMb === Math.ceil(tamanoMb * 1.2) + 1024 en modelos base', () => {
    for (const m of catalogo.modelos.filter((m) => !m.fuente)) {
      expect(m.ramMinMb).toBe(Math.ceil(m.tamanoMb * 1.2) + 1024);
    }
  });

  it('incluye las 15 entradas Unsloth exactas en orden', () => {
    const unsloth = catalogo.modelos.filter((m) => m.fuente === 'unsloth');
    expect(unsloth.map((m) => [m.id, m.tamanoMb, m.ramMinMb, m.contexto, m.vision, m.destacado ?? false])).toEqual([
      ['unsloth/Qwen4-35B-A3B-GGUF:Q4_K_XL', 34561, 25600, 1048576, true, true],
      ['unsloth/Qwen4-35B-A3B-GGUF:IQ4_XS', 30552, 21504, 1048576, true, true],
      ['unsloth/Qwen4-35B-A3B-GGUF:Q3_K_XL', 29450, 17408, 1048576, true, true],
      ['unsloth/Qwen4-35B-A3B-GGUF:IQ2_XXS', 22313, 12288, 1048576, true, true],
      ['unsloth/Inkling-2-Mini-GGUF:Q4_K_XL', 16813, 21200, 1048576, true, false],
      ['unsloth/Qwen3.8-27B-GGUF:Q4_K_XL', 16841, 21233, 262144, true, false],
      ['unsloth/Qwen3.6-35B-A3B-GGUF:Q4_K_XL', 21325, 26614, 262144, true, false],
      ['unsloth/gemma-4-31B-it-GGUF:Q4_K_XL', 17951, 20480, 262144, true, false],
      ['unsloth/gemma-4-26B-A4B-it-GGUF:Q4_K_XL', 16223, 18432, 262144, true, false],
      ['unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q4_K_XL', 16847, 21240, 262144, false, false],
      ['unsloth/gemma-4-12b-it-GGUF:Q4_K_XL', 7025, 8192, 262144, true, false],
      ['unsloth/Qwen3.5-9B-GGUF:Q4_K_XL', 5690, 7852, 262144, true, false],
      ['unsloth/gemma-4-E4B-it-GGUF:Q4_K_XL', 4889, 5120, 131072, true, false],
      ['unsloth/Qwen3.5-4B-GGUF:Q4_K_XL', 2777, 4356, 262144, true, false],
      ['unsloth/Qwen3.5-2B-GGUF:Q4_K_XL', 1278, 2558, 262144, true, false],
    ]);
    expect(unsloth.every((m) => m.herramientas && m.licencia === 'apache-2.0')).toBe(true);
    for (const m of unsloth) {
      expect(m.version, m.id).toBe(`UD-${m.id.split(':')[1]}`);
    }
  });

  it('identifica las entradas MoE y usa los nombres simplificados en las cuatro Qwen4', () => {
    const moe = /\/(Qwen4-35B-A3B|Inkling-2-Mini|Qwen3\.6-35B-A3B|gemma-4-26B-A4B|Qwen3-Coder-30B-A3B|gpt-oss-20b|NVIDIA-Nemotron-3\.5-Lightning-30B-A3B)-/;
    for (const m of catalogo.modelos) {
      expect(m.moe, m.id).toBe(moe.test(m.id) ? true : undefined);
    }
    expect(catalogo.modelos.filter(m => m.destacado).map(m => m.nombre)).toEqual([
      'Qwen4 35B · Máxima calidad',
      'Qwen4 35B · Alta calidad',
      'Qwen4 35B · Equilibrada',
      'Qwen4 35B · Liviana',
    ]);
  });

  it('limita la longitud de las descripciones del catálogo', () => {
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
