import { leerAgotados } from './orquestador-revision.js';
import { leerRecibos } from './actualizaciones-plan.js';
import { archivoConsumo, carpetaFondo, leerConsumo, leerTareas, type Tarea } from './chat-agente-tareas.js';

export type TipoAviso = 'turno-fin' | 'permiso' | 'sin-cuota' | 'tarea-fin' | 'agente-sin-cuota' | 'actualizacion' | 'prueba';
export type Aviso = {
  id: number; tipo: TipoAviso; titulo: string; detalle: string; ok: boolean; fecha: string;
  conversacion?: string; permiso?: string;
};
type Oyente = (a: Aviso) => void;

const oyentes = new Set<Oyente>();
let siguiente = 1;

export function suscribirAvisos(oyente: Oyente): () => void {
  oyentes.add(oyente);
  return () => { oyentes.delete(oyente); };
}

export function publicarAviso(datos: Omit<Aviso, 'id' | 'fecha'>): Aviso {
  const aviso: Aviso = { ...datos, id: siguiente++, fecha: new Date().toISOString() };
  for (const oyente of oyentes) {
    try { oyente(aviso); } catch { /* Un canal roto no frena a los demás. */ }
  }
  return aviso;
}

// Estado que el vigía compara entre una vuelta y la siguiente.
export type Foto = { tareas: Map<string, Tarea['estado']>; agotados: Set<string>; recibo: string | null };

export function fotoActual(tareas: Tarea[], agotados: { agente: string }[], recibo: { inicio: string | null; resultado: string } | undefined): Foto {
  return {
    tareas: new Map(tareas.map(t => [t.clave, t.estado])),
    agotados: new Set(agotados.map(a => a.agente)),
    recibo: recibo && recibo.resultado !== 'en_curso' ? `${recibo.inicio}|${recibo.resultado}` : null,
  };
}

// Avisos nuevos entre dos fotos: tareas que dejaron de correr, agentes recién sin cuota y un recibo nuevo.
export function cambios(
  antes: Foto, ahora: Foto, tareas: Tarea[], recibo: { resultado: string; motivo: string | null } | undefined,
): Omit<Aviso, 'id' | 'fecha'>[] {
  const avisos: Omit<Aviso, 'id' | 'fecha'>[] = [];
  for (const t of tareas) {
    if (antes.tareas.get(t.clave) === 'corriendo' && t.estado !== 'corriendo') {
      avisos.push({
        tipo: 'tarea-fin', ok: t.estado === 'ok',
        titulo: `${t.id} (${t.repo}) ${t.estado === 'ok' ? 'terminó bien' : t.estado === 'fallo' ? 'falló' : 'se cortó'}`,
        detalle: [t.agente, t.modelo].filter(Boolean).join(' · ') + (t.ultimo ? ` — ${t.ultimo}` : ''),
      });
    }
  }
  for (const agente of ahora.agotados) {
    if (!antes.agotados.has(agente)) avisos.push({ tipo: 'agente-sin-cuota', ok: false, titulo: `${agente} se quedó sin cuota`, detalle: 'El orquestador usará el siguiente agente de la prioridad.' });
  }
  if (ahora.recibo && ahora.recibo !== antes.recibo && recibo) {
    avisos.push({
      tipo: 'actualizacion', ok: recibo.resultado === 'correcta',
      titulo: `Actualización de Labcron: ${recibo.resultado}`, detalle: recibo.motivo ?? '',
    });
  }
  return avisos;
}

// Mira cada 15 s las tareas, los agentes sin cuota y los recibos. La primera vuelta solo toma la foto.
export function iniciarVigia(home: string, intervalo = 15_000): () => void {
  let antes: Foto | undefined;
  const vuelta = () => {
    try {
      const ahoraMs = Date.now();
      const tareas = leerTareas(carpetaFondo(home), leerConsumo(archivoConsumo(home), ahoraMs - 24 * 3600_000), ahoraMs);
      const recibo = leerRecibos()[0];
      const foto = fotoActual(tareas, leerAgotados(home, ahoraMs), recibo);
      if (antes) for (const a of cambios(antes, foto, tareas, recibo)) publicarAviso(a);
      antes = foto;
    } catch { /* Sin carpetas todavía: se intenta en la próxima vuelta. */ }
  };
  vuelta();
  const reloj = setInterval(vuelta, intervalo);
  reloj.unref();
  return () => clearInterval(reloj);
}