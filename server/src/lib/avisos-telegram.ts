import { randomInt, randomBytes } from 'node:crypto';
import { getSetting, setSetting } from '../db/index.js';
import { decrypt, encrypt } from './crypto.js';
import { suscribirAvisos, type Aviso } from './avisos.js';

const CLAVE_TOKEN = 'avisos_telegram_token';
const CLAVE_CHAT = 'avisos_telegram_chat';
const CLAVE_BOT = 'avisos_telegram_bot';
const API = 'https://api.telegram.org';
export const esTokenTelegram = (v: unknown): v is string => typeof v === 'string' && /^\d{5,15}:[\w-]{30,60}$/.test(v);

type Pedir = (metodo: string, cuerpo?: Record<string, unknown>) => Promise<any>;
type Responder = (conversacion: string, permiso: string, aprobar: boolean) => boolean;

let codigo: { valor: string; expira: number } | null = null;
let detenerBucle: (() => void) | null = null;
let responderPermiso: Responder = () => false;
const permisos = new Map<string, { conversacion: string; permiso: string }>();

export function leerToken(): string | null {
  const guardado = getSetting(CLAVE_TOKEN);
  if (!guardado) return null;
  try {
    const { encrypted, iv, authTag } = JSON.parse(guardado);
    return decrypt(encrypted, iv, authTag);
  } catch { return null; }
}

export function estadoTelegram() {
  return {
    configurado: !!getSetting(CLAVE_TOKEN),
    vinculado: !!getSetting(CLAVE_CHAT),
    bot: getSetting(CLAVE_BOT) ?? null,
    codigo: codigo && codigo.expira > Date.now() ? codigo : null,
  };
}

export const pedidoTelegram = (token: string): Pedir => async (metodo, cuerpo) => {
  const res = await fetch(`${API}/bot${token}/${metodo}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo ?? {}),
    signal: AbortSignal.timeout(40_000),
  });
  const json = await res.json() as { ok: boolean; result?: unknown; description?: string };
  if (!json.ok) throw new Error(json.description ?? `Telegram respondió ${res.status}`);
  return json.result;
};

export async function guardarToken(token: string, pedir: Pedir = pedidoTelegram(token)): Promise<string> {
  const yo = await pedir('getMe') as { username?: string };
  setSetting(CLAVE_TOKEN, JSON.stringify(encrypt(token)));
  setSetting(CLAVE_BOT, yo.username ?? '');
  setSetting(CLAVE_CHAT, '');
  reiniciarTelegram();
  return yo.username ?? '';
}

export function olvidarTelegram(): void {
  for (const clave of [CLAVE_TOKEN, CLAVE_CHAT, CLAVE_BOT]) setSetting(clave, '');
  codigo = null;
  detenerBucle?.();
  detenerBucle = null;
}

export function nuevoCodigo(): { valor: string; expira: number } {
  codigo = { valor: String(randomInt(100000, 1000000)), expira: Date.now() + 10 * 60_000 };
  return codigo;
}

export function alResponderPermiso(fn: Responder): void { responderPermiso = fn; }

// Texto del aviso para Telegram (HTML). Los permisos llevan botones Aprobar / Rechazar.
export function mensajeAviso(a: Aviso): { text: string; parse_mode: 'HTML'; reply_markup?: unknown } {
  const escapar = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const icono = a.tipo === 'permiso' ? '🔐' : a.ok ? '✅' : '⚠️';
  const text = `${icono} <b>${escapar(a.titulo)}</b>${a.detalle ? `\n${escapar(a.detalle.slice(0, 800))}` : ''}`;
  if (a.tipo !== 'permiso' || !a.conversacion || !a.permiso) return { text, parse_mode: 'HTML' };
  const corto = randomBytes(6).toString('hex');
  permisos.set(corto, { conversacion: a.conversacion, permiso: a.permiso });
  return {
    text, parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: '✅ Aprobar', callback_data: `p:${corto}:1` }, { text: '❌ Rechazar', callback_data: `p:${corto}:0` }]] },
  };
}

// Procesa una actualización de Telegram. Devuelve las llamadas a hacer (para probarlo sin red).
export function procesarUpdate(u: any, chatVinculado: string | null): { metodo: string; cuerpo: Record<string, unknown> }[] {
  const llamadas: { metodo: string; cuerpo: Record<string, unknown> }[] = [];
  const texto = typeof u?.message?.text === 'string' ? u.message.text.trim() : '';
  const chat = u?.message?.chat?.id ?? u?.callback_query?.message?.chat?.id;
  if (texto) {
    const m = texto.match(/^\/(?:vincular|start)\s+(\d{6})$/);
    if (m && codigo && codigo.expira > Date.now() && m[1] === codigo.valor) {
      setSetting(CLAVE_CHAT, String(chat));
      codigo = null;
      llamadas.push({ metodo: 'sendMessage', cuerpo: { chat_id: chat, text: '✅ Listo: este chat recibirá los avisos de Labcron.' } });
    } else if (String(chat) === chatVinculado) {
      llamadas.push({ metodo: 'sendMessage', cuerpo: { chat_id: chat, text: 'Aquí llegan los avisos de Labcron. Los permisos traen botones para aprobar o rechazar.' } });
    }
    return llamadas;
  }
  const cb = u?.callback_query;
  if (cb && String(chat) === chatVinculado && typeof cb.data === 'string') {
    const [, corto, valor] = cb.data.split(':');
    const pendiente = permisos.get(corto);
    permisos.delete(corto);
    const aprobar = valor === '1';
    const hecho = !!pendiente && responderPermiso(pendiente.conversacion, pendiente.permiso, aprobar);
    llamadas.push({ metodo: 'answerCallbackQuery', cuerpo: { callback_query_id: cb.id, text: hecho ? (aprobar ? 'Aprobado' : 'Rechazado') : 'Esa pregunta ya no está pendiente.' } });
    if (hecho) {
      llamadas.push({
        metodo: 'editMessageText',
        cuerpo: { chat_id: chat, message_id: cb.message.message_id, text: `${cb.message.text ?? ''}\n\n${aprobar ? '✅ Aprobado' : '❌ Rechazado'} desde Telegram` },
      });
    }
  }
  return llamadas;
}

// Bucle de getUpdates (long polling) y envío de avisos al chat vinculado.
export function reiniciarTelegram(): void {
  detenerBucle?.();
  detenerBucle = null;
  const token = leerToken();
  if (!token) return;
  const pedir = pedidoTelegram(token);
  let vivo = true;
  let offset = 0;
  const desuscribir = suscribirAvisos(a => {
    const chat = getSetting(CLAVE_CHAT);
    if (chat) void pedir('sendMessage', { chat_id: chat, ...mensajeAviso(a) }).catch(() => { /* Sin red: se pierde este aviso. */ });
  });
  void (async () => {
    while (vivo) {
      try {
        const updates = await pedir('getUpdates', { offset, timeout: 30, allowed_updates: ['message', 'callback_query'] }) as { update_id: number }[];
        for (const u of updates) {
          offset = u.update_id + 1;
          for (const l of procesarUpdate(u, getSetting(CLAVE_CHAT) || null)) await pedir(l.metodo, l.cuerpo).catch(() => {});
        }
      } catch {
        if (vivo) await new Promise(r => setTimeout(r, 10_000));
      }
    }
  })();
  detenerBucle = () => { vivo = false; desuscribir(); };
}