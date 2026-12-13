type T = (clave: string, vars?: Record<string, string | number>) => string

export const COMANDOS = ['estado', 'tareas', 'consumo', 'prioridad', 'detener', 'ayuda'] as const
export type Comando = (typeof COMANDOS)[number]

export function leerComando(texto: string): Comando | 'desconocido' | null {
  const m = texto.trim().match(/^\/(\S+)$/)
  if (!m) return null
  return (COMANDOS as readonly string[]).includes(m[1]) ? (m[1] as Comando) : 'desconocido'
}

export const duracion = (seg: number) => {
  const h = Math.floor(seg / 3600)
  const m = Math.floor((seg % 3600) / 60)
  const s = seg % 60
  return h ? `${h} h ${m} min` : m ? `${m} min ${s} s` : `${s} s`
}
const celda = (v: unknown) => String(v ?? '—').replace(/\|/g, '\\|').replace(/\n/g, ' ')
const tabla = (encabezados: string[], filas: unknown[][]) =>
  [`| ${encabezados.join(' | ')} |`, `|${encabezados.map(() => '---').join('|')}|`, ...filas.map(f => `| ${f.map(celda).join(' | ')} |`)].join('\n')

type Revision = { disponible: boolean; filas: { estado: 'ok' | 'aviso' | 'falla'; nombre: string; detalle: string }[]; error?: string }
type Agotado = { agente: string; hasta: number }
export function textoEstado(t: T, revision: Revision, agotados: Agotado[], locale: string): string {
  const marca = { ok: '✅', aviso: '⚠️', falla: '❌' }
  const partes = [`**${t('agent.cmd.statusTitle')}**`]
  partes.push(revision.disponible
    ? tabla(['', t('agent.cmd.check'), t('agent.cmd.detail')], revision.filas.map(f => [marca[f.estado], f.nombre, f.detalle]))
    : t('agent.cmd.statusUnavailable', { error: revision.error ?? '' }))
  const hora = (ms: number) => new Date(ms).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  partes.push(agotados.length
    ? `**${t('agent.cmd.noQuota')}:** ${agotados.map(a => t('agent.cmd.until', { agente: a.agente, hora: hora(a.hasta) })).join(', ')}`
    : `**${t('agent.cmd.noQuota')}:** ${t('agent.cmd.none')}`)
  return partes.join('\n\n')
}

type Tarea = { id: string; repo: string; agente: string | null; modelo: string | null; estado: string; seg: number; tokens: number | null; ultimo: string }
export function textoTareas(t: T, tareas: Tarea[]): string {
  if (!tareas.length) return t('agent.cmd.noTasks')
  return `**${t('agent.cmd.tasksTitle')}**\n\n` + tabla(
    [t('agent.cmd.task'), t('agent.cmd.agent'), t('agent.cmd.model'), t('agent.cmd.state'), t('agent.cmd.time'), 'Tokens'],
    tareas.map(x => [`${x.id} (${x.repo})`, x.agente, x.modelo, t(`agent.taskState.${x.estado}`), duracion(x.seg), x.tokens?.toLocaleString() ?? '—']),
  )
}

type Fila = { agente: string; tareas: number; tokens: number; seg: number }
export function textoConsumo(t: T, hoy: Fila[], semana: Fila[]): string {
  const bloque = (titulo: string, filas: Fila[]) => `**${titulo}**\n\n` + (filas.length
    ? tabla([t('agent.cmd.agent'), t('agent.cmd.tasks'), 'Tokens', t('agent.cmd.time')], filas.map(f => [f.agente, f.tareas, f.tokens.toLocaleString(), duracion(f.seg)]))
    : t('agent.cmd.none'))
  return [bloque(t('agent.cmd.today'), hoy), bloque(t('agent.cmd.week'), semana)].join('\n\n')
}

type Agente = { id: string; activo: boolean; modelo?: string | null; predeterminado?: string | null }
export function textoPrioridad(t: T, agentes: Agente[]): string {
  return `**${t('agent.cmd.priorityTitle')}**\n\n` + tabla(
    ['#', t('agent.cmd.agent'), t('agent.cmd.state'), t('agent.cmd.model')],
    agentes.map((a, i) => [i + 1, a.id, a.activo ? t('agent.cmd.active') : t('agent.cmd.inactive'), a.modelo ?? a.predeterminado ?? '—']),
  )
}

export function textoAyuda(t: T): string {
  return `**${t('agent.cmd.helpTitle')}**\n\n` + COMANDOS.map(c => `- \`/${c}\` — ${t(`agent.cmd.help.${c}`)}`).join('\n')
}