import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { getDefaultDbPath } from '../db/index.js';
import type { Evento, MotorId } from './chat-agente.js';

export type Paso = { id: string; nombre: string; detalle: string; salida?: string; error?: boolean };
export type Mensaje = { rol: 'usuario' | 'agente'; texto: string; pasos: Paso[]; costo?: number | null; tokens?: number | null; error?: string; permiso?: { id: string; herramienta: string; detalle: string }; fecha: string };
export type Conversacion = { id: string; titulo: string; motor: MotorId; modelo?: string; cwd: string; sesion?: string; creada: string; actualizada: string; mensajes: Mensaje[] };
export type ResumenConversacion = Omit<Conversacion, 'mensajes' | 'sesion'> & { mensajes: number };

const ID = /^[0-9a-f-]{36}$/;
export const carpetaHistorial = (dir = path.dirname(getDefaultDbPath())) => path.join(dir, 'chat-agente');
const archivo = (id: string, dir?: string) => path.join(carpetaHistorial(dir), `${id}.json`);

export function nuevaConversacion(motor: MotorId, cwd: string, mensaje: string, modelo?: string): Conversacion {
  const ahora = new Date().toISOString();
  const titulo = mensaje.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Conversación';
  return { id: randomUUID(), titulo, motor, ...(modelo ? { modelo } : {}), cwd, creada: ahora, actualizada: ahora, mensajes: [] };
}

export function leerConversacion(id: string, dir?: string): Conversacion | undefined {
  if (!ID.test(id)) return undefined;
  try { return JSON.parse(fs.readFileSync(archivo(id, dir), 'utf8')) as Conversacion; } catch { return undefined; }
}

export function guardarConversacion(c: Conversacion, dir?: string): void {
  fs.mkdirSync(carpetaHistorial(dir), { recursive: true });
  c.actualizada = new Date().toISOString();
  const destino = archivo(c.id, dir);
  fs.writeFileSync(destino + '.tmp', JSON.stringify(c));
  fs.renameSync(destino + '.tmp', destino);
}

export function borrarConversacion(id: string, dir?: string): boolean {
  if (!ID.test(id)) return false;
  try { fs.unlinkSync(archivo(id, dir)); return true; } catch { return false; }
}

export function listarConversaciones(dir?: string): ResumenConversacion[] {
  let nombres: string[] = [];
  try { nombres = fs.readdirSync(carpetaHistorial(dir)).filter(n => n.endsWith('.json')); } catch { return []; }
  const lista: ResumenConversacion[] = [];
  for (const n of nombres) {
    const c = leerConversacion(n.slice(0, -5), dir);
    if (!c) continue;
    const { mensajes, sesion: _sesion, ...resto } = c;
    lista.push({ ...resto, mensajes: mensajes.length });
  }
  return lista.sort((a, b) => b.actualizada.localeCompare(a.actualizada)).slice(0, 50);
}

// Aplica un evento al mensaje del agente en curso (y la sesión a la conversación).
export function aplicarEvento(c: Conversacion, m: Mensaje, e: Evento): void {
  switch (e.tipo) {
    case 'sesion': c.sesion = e.id; break;
    case 'texto': m.texto += e.texto; break;
    case 'herramienta': m.pasos.push({ id: e.id, nombre: e.nombre, detalle: e.detalle }); break;
    case 'salida': {
      const paso = m.pasos.find(p => p.id === e.id);
      if (paso) Object.assign(paso, { salida: e.texto, error: e.error });
      break;
    }
    case 'permiso': m.permiso = { id: e.id, herramienta: e.herramienta, detalle: e.detalle }; break;
    case 'permiso-respondido':
      if (m.permiso?.id === e.id) {
        m.pasos.push({ id: `permiso-${e.id}`, nombre: 'permiso', detalle: `${m.permiso.herramienta}: ${m.permiso.detalle}`, salida: e.aprobado ? 'aprobado' : 'rechazado', error: !e.aprobado });
        delete m.permiso;
      }
      break;
    case 'fin': m.costo = e.costo; m.tokens = e.tokens; delete m.permiso; break;
    case 'error': m.error = e.mensaje; delete m.permiso; break;
  }
}
