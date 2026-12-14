import fs from 'node:fs';
import path from 'node:path';
import { carpetaHistorial } from './chat-agente-historial.js';
import type { MotorId } from './chat-agente.js';

export type Reglas = { autoAprobar: string[]; bloquear: string[] };
export type Decision = 'aprobar' | 'rechazar' | 'preguntar';
export type Origen = 'panel' | 'telegram' | 'regla';
export type EntradaRegistro = {
  fecha: string; conversacion: string; titulo: string; cwd: string; motor: MotorId; modelo?: string;
  tipo: 'turno-inicio' | 'turno-fin' | 'herramienta' | 'permiso'; detalle: string; aprobado?: boolean; origen?: Origen; ok?: boolean;
};

const REGLAS_VACIAS: Reglas = { autoAprobar: [], bloquear: [] };
const archivoReglas = (dir?: string) => path.join(carpetaHistorial(dir), 'reglas.json');
const archivoRegistro = (dir?: string) => path.join(carpetaHistorial(dir), 'registro.jsonl');
// En Windows la misma carpeta puede llegar con / o \ y otras mayúsculas.
const claveCarpeta = (cwd: string) => {
  const r = path.resolve(cwd);
  return process.platform === 'win32' ? r.toLowerCase() : r;
};

function leerTodas(dir?: string): Record<string, Reglas> {
  try { return JSON.parse(fs.readFileSync(archivoReglas(dir), 'utf8')) as Record<string, Reglas>; } catch { return {}; }
}

export function leerReglas(cwd: string, dir?: string): Reglas {
  const r = leerTodas(dir)[claveCarpeta(cwd)];
  return r ? { autoAprobar: [...r.autoAprobar], bloquear: [...r.bloquear] } : { ...REGLAS_VACIAS, autoAprobar: [], bloquear: [] };
}

export function validarReglas(v: unknown): Reglas | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const { autoAprobar, bloquear } = v as Record<string, unknown>;
  const lista = (x: unknown) => Array.isArray(x) && x.length <= 50 && x.every(s => typeof s === 'string' && s.trim().length > 0 && s.length <= 120);
  if (!lista(autoAprobar) || !lista(bloquear)) return undefined;
  const limpiar = (x: string[]) => [...new Set(x.map(s => s.trim()))];
  return { autoAprobar: limpiar(autoAprobar as string[]), bloquear: limpiar(bloquear as string[]) };
}

export function guardarReglas(cwd: string, reglas: Reglas, dir?: string): void {
  const todas = leerTodas(dir);
  todas[claveCarpeta(cwd)] = reglas;
  fs.mkdirSync(carpetaHistorial(dir), { recursive: true });
  fs.writeFileSync(archivoReglas(dir), JSON.stringify(todas, null, 2));
}

// Lo bloqueado gana siempre; después «Permitir todo»; después la lista de autoaprobadas; el resto se pregunta.
export function decidir(reglas: Reglas, herramienta: string, entrada: unknown, permitirTodo: boolean): Decision {
  const comando = entrada && typeof entrada === 'object' && typeof (entrada as Record<string, unknown>).command === 'string'
    ? ((entrada as Record<string, unknown>).command as string).toLowerCase() : '';
  if (reglas.bloquear.some(b => b === herramienta || (comando && comando.includes(b.toLowerCase())))) return 'rechazar';
  if (permitirTodo || reglas.autoAprobar.includes(herramienta)) return 'aprobar';
  return 'preguntar';
}

export function registrar(entrada: Omit<EntradaRegistro, 'fecha'>, dir?: string): void {
  try {
    fs.mkdirSync(carpetaHistorial(dir), { recursive: true });
    fs.appendFileSync(archivoRegistro(dir), JSON.stringify({ fecha: new Date().toISOString(), ...entrada }) + '\n');
  } catch { /* El registro nunca frena al agente. */ }
}

export function leerRegistro(opciones: { cwd?: string; limite?: number }, dir?: string): EntradaRegistro[] {
  let texto = '';
  try { texto = fs.readFileSync(archivoRegistro(dir), 'utf8'); } catch { return []; }
  const limite = Math.min(Math.max(opciones.limite ?? 200, 1), 1000);
  const clave = opciones.cwd ? claveCarpeta(opciones.cwd) : undefined;
  const filas: EntradaRegistro[] = [];
  const lineas = texto.split('\n');
  for (let i = lineas.length - 1; i >= 0 && filas.length < limite; i--) {
    if (!lineas[i].trim()) continue;
    try {
      const e = JSON.parse(lineas[i]) as EntradaRegistro;
      if (!clave || claveCarpeta(e.cwd) === clave) filas.push(e);
    } catch { /* Línea rota. */ }
  }
  return filas;
}
