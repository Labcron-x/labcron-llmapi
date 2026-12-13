import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { clasificarArchivos, leerRecibos, planRepo } from '../../lib/actualizaciones-plan.js';

let tmp: string;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-')); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const git = (dir: string, ...args: string[]) =>
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' });
const escribir = (dir: string, archivo: string, contenido = 'x') => {
  fs.mkdirSync(path.dirname(path.join(dir, archivo)), { recursive: true });
  fs.writeFileSync(path.join(dir, archivo), contenido);
};

it('clasifica qué implica cada cambio', () => {
  expect(clasificarArchivos(['docs/agentes/tareas/T1.md', 'README.md'])).toEqual({ recompila: false, dependencias: false, migraciones: false });
  expect(clasificarArchivos(['client/src/App.tsx'])).toEqual({ recompila: true, dependencias: false, migraciones: false });
  expect(clasificarArchivos(['package-lock.json', 'server/src/db/migrations/20270101_x.ts']))
    .toEqual({ recompila: true, dependencias: true, migraciones: true });
});

it('arma el plan con los cambios pendientes de la rama remota', () => {
  const origen = path.join(tmp, 'origen');
  const copia = path.join(tmp, 'copia');
  fs.mkdirSync(origen);
  git(origen, 'init', '-q', '-b', 'main');
  escribir(origen, 'README.md');
  git(origen, 'add', '.');
  git(origen, 'commit', '-q', '-m', 'inicio');
  execFileSync('git', ['clone', '-q', origen, copia]);
  escribir(origen, 'package-lock.json', '{}');
  escribir(origen, 'server/src/db/migrations/20270101_x.ts');
  git(origen, 'add', '.');
  git(origen, 'commit', '-q', '-m', 'feat: dependencias y migración');
  escribir(origen, 'docs/nota.md');
  git(origen, 'add', '.');
  git(origen, 'commit', '-q', '-m', 'docs: nota');
  git(copia, 'fetch', '-q');
  return planRepo('router', copia, { buscar: false }).then(plan => {
    expect(plan).toMatchObject({ id: 'router', total: 2, recompila: true, dependencias: true, migraciones: true });
    expect(plan?.cambios.map(c => c.titulo)).toEqual(['docs: nota', 'feat: dependencias y migración']);
    expect(plan?.cambios[0]?.hash).toMatch(/^[0-9a-f]{7,}$/);
  });
});

it('sin repo git no hay plan', async () => {
  expect(await planRepo('router', tmp, { buscar: false })).toBeUndefined();
});

it('lee los recibos del más nuevo al más viejo y marca como interrumpida una en curso vieja', () => {
  const carpeta = path.join(tmp, '.labcron-recibos');
  fs.mkdirSync(carpeta);
  const ahora = Date.parse('2026-12-13T12:00:00Z');
  const recibo = (nombre: string, datos: object) => fs.writeFileSync(path.join(carpeta, `${nombre}.json`), JSON.stringify(datos));
  recibo('20261213-100000', { inicio: '2026-12-13T10:00:00Z', fin: null, resultado: 'en_curso', etapa: 'compilar' });
  recibo('20261213-115000', { inicio: '2026-12-13T11:50:00Z', fin: null, resultado: 'en_curso', etapa: 'compilar' });
  recibo('20261212-090000', { inicio: '2026-12-12T09:00:00Z', fin: '2026-12-12T09:04:00Z', resultado: 'revertida', etapa: 'compilar', motivo: 'falló la compilación', desde: 'abc1234', hasta: 'def5678' });
  recibo('20261211-090000', { resultado: 'inventado' });
  fs.writeFileSync(path.join(carpeta, '20261210-090000.json'), '{roto');
  const recibos = leerRecibos(tmp, ahora);
  expect(recibos.map(r => r.resultado)).toEqual(['en_curso', 'interrumpida', 'revertida']);
  expect(recibos[1]?.motivo).toBe('la actualización no terminó');
  expect(recibos[2]).toEqual({ inicio: '2026-12-12T09:00:00Z', fin: '2026-12-12T09:04:00Z', resultado: 'revertida', etapa: 'compilar', motivo: 'falló la compilación', desde: 'abc1234', hasta: 'def5678' });
});

it('sin carpeta de recibos devuelve una lista vacía y guarda como mucho 10', () => {
  expect(leerRecibos(tmp)).toEqual([]);
  const carpeta = path.join(tmp, '.labcron-recibos');
  fs.mkdirSync(carpeta);
  for (let i = 10; i < 25; i++) fs.writeFileSync(path.join(carpeta, `202612${i}-000000.json`), JSON.stringify({ resultado: 'correcta' }));
  expect(leerRecibos(tmp)).toHaveLength(10);
});
