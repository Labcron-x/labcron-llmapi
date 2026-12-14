import { describe, expect, it } from 'vitest';
import { cambios, fotoActual, publicarAviso, suscribirAvisos } from '../../lib/avisos.js';
import { esTokenTelegram, mensajeAviso } from '../../lib/avisos-telegram.js';

const tarea = (clave: string, estado: 'corriendo' | 'ok' | 'fallo' | 'cortada') => ({
  clave, repo: 'r', id: clave, agente: 'agy', modelo: 'm', base: null, estado, codigo: null, inicio: 0, seg: 1, tokens: null, ultimo: 'listo',
});

describe('avisos', () => {
  it('reparte los avisos a los suscritos y deja de hacerlo al desuscribir', () => {
    const vistos: string[] = [];
    const quitar = suscribirAvisos(a => vistos.push(a.titulo));
    suscribirAvisos(() => { throw new Error('canal roto'); });
    publicarAviso({ tipo: 'prueba', ok: true, titulo: 'uno', detalle: '' });
    quitar();
    publicarAviso({ tipo: 'prueba', ok: true, titulo: 'dos', detalle: '' });
    expect(vistos).toEqual(['uno']);
  });

  it('avisa de tareas que terminan, agentes sin cuota y recibos nuevos', () => {
    const antes = fotoActual([tarea('T1', 'corriendo'), tarea('T2', 'corriendo')], [], { inicio: 'a', resultado: 'correcta' });
    const tareas = [tarea('T1', 'ok'), tarea('T2', 'fallo'), tarea('T3', 'corriendo')];
    const recibo = { inicio: 'b', resultado: 'revertida', motivo: 'falló la compilación' };
    const ahora = fotoActual(tareas, [{ agente: 'agy' }], recibo);
    const avisos = cambios(antes, ahora, tareas, recibo);
    expect(avisos.map(a => [a.tipo, a.ok, a.titulo])).toEqual([
      ['tarea-fin', true, 'T1 (r) terminó bien'],
      ['tarea-fin', false, 'T2 (r) falló'],
      ['agente-sin-cuota', false, 'agy se quedó sin cuota'],
      ['actualizacion', false, 'Actualización de Labcron: revertida'],
    ]);
    expect(cambios(ahora, ahora, tareas, recibo)).toEqual([]);
  });

  it('valida tokens de Telegram y arma los botones de permiso', () => {
    expect(esTokenTelegram('123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw')).toBe(true);
    expect(esTokenTelegram('hola')).toBe(false);
    const m = mensajeAviso({ id: 1, tipo: 'permiso', ok: true, titulo: 'Permiso <x>', detalle: 'Write: a.txt', fecha: '', conversacion: 'c', permiso: 'p' }) as any;
    expect(m.text).toBe('🔐 <b>Permiso &lt;x&gt;</b>\nWrite: a.txt');
    expect(m.reply_markup.inline_keyboard[0].map((b: any) => b.text)).toEqual(['✅ Aprobar', '❌ Rechazar']);
    expect(m.reply_markup.inline_keyboard[0][0].callback_data).toMatch(/^p:[0-9a-f]{12}:1$/);
    expect(mensajeAviso({ id: 2, tipo: 'tarea-fin', ok: true, titulo: 'T1', detalle: '', fecha: '' })).toEqual({ text: '✅ <b>T1</b>', parse_mode: 'HTML' });
  });
});