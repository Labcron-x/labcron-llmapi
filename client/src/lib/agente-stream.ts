import { API_BASE, getToken } from '@/lib/api'

export type EventoAgente =
  | { tipo: 'conversacion'; id: string; titulo: string }
  | { tipo: 'sesion' }
  | { tipo: 'texto'; texto: string }
  | { tipo: 'herramienta'; id: string; nombre: string; detalle: string }
  | { tipo: 'salida'; id: string; texto: string; error: boolean }
  | { tipo: 'permiso'; id: string; herramienta: string; detalle: string; auto?: boolean }
  | { tipo: 'permiso-respondido'; id: string; aprobado: boolean; origen?: 'panel' | 'telegram' | 'regla' }
  | { tipo: 'sin-cuota' }
  | { tipo: 'fin'; costo: number | null; tokens: number | null }
  | { tipo: 'error'; mensaje: string }
  | { tipo: 'listo' }

// Separa los eventos SSE de un trozo de texto; devuelve los eventos completos y lo que sobra.
export function partirEventos(bufer: string): { eventos: EventoAgente[]; resto: string } {
  const partes = bufer.split('\n\n')
  const resto = partes.pop() ?? ''
  const eventos: EventoAgente[] = []
  for (const parte of partes) {
    const linea = parte.split('\n').find(l => l.startsWith('data: '))
    if (!linea) continue
    try { eventos.push(JSON.parse(linea.slice(6)) as EventoAgente) } catch { /* trozo inválido */ }
  }
  return { eventos, resto }
}

export async function enviarTurno(cuerpo: Record<string, unknown>, alEvento: (e: EventoAgente) => void): Promise<void> {
  const token = getToken()
  const res = await fetch(`${API_BASE}/api/labcron/agente/turno`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(cuerpo),
  })
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => null) as { error?: { message?: string } } | null
    throw new Error(body?.error?.message ?? `HTTP ${res.status}`)
  }
  const lector = res.body.getReader()
  const decoder = new TextDecoder()
  let bufer = ''
  for (;;) {
    const { done, value } = await lector.read()
    if (done) break
    const { eventos, resto } = partirEventos(bufer + decoder.decode(value, { stream: true }))
    bufer = resto
    eventos.forEach(alEvento)
  }
}
