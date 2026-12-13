import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Plus, Square, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Markdown } from '@/components/markdown'
import { useI18n } from '@/i18n'
import { apiFetch, type ApiError } from '@/lib/api'
import { enviarTurno, type EventoAgente } from '@/lib/agente-stream'
import { cn } from '@/lib/utils'

type MotorId = 'claude' | 'codex' | 'router'
type Motor = { id: MotorId; disponible: boolean; motivo?: string; modelos?: { id: string; nombre: string }[] }
type Paso = { id: string; nombre: string; detalle: string; salida?: string; error?: boolean }
type Mensaje = { rol: 'usuario' | 'agente'; texto: string; pasos: Paso[]; costo?: number | null; tokens?: number | null; error?: string; fecha: string }
type Resumen = { id: string; titulo: string; motor: MotorId; modelo?: string; cwd: string; actualizada: string; enCurso: boolean }
type Conversacion = Resumen & { mensajes: Mensaje[] }
type Ventana = { usado: number }
type Limites = Record<'claude' | 'codex', { disponible: boolean; cincoHoras?: Ventana; semanal?: Ventana }>

const base = '/api/labcron/agente'
const nombreCarpeta = (cwd: string) => cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd

function aplicar(m: Mensaje, e: EventoAgente): Mensaje {
  switch (e.tipo) {
    case 'texto': return { ...m, texto: m.texto + e.texto }
    case 'herramienta': return { ...m, pasos: [...m.pasos, { id: e.id, nombre: e.nombre, detalle: e.detalle }] }
    case 'salida': return { ...m, pasos: m.pasos.map(p => (p.id === e.id ? { ...p, salida: e.texto, error: e.error } : p)) }
    case 'fin': return { ...m, costo: e.costo, tokens: e.tokens }
    case 'error': return { ...m, error: e.mensaje }
    default: return m
  }
}

function Pasos({ pasos }: { pasos: Paso[] }) {
  const { t } = useI18n()
  if (!pasos.length) return null
  return (
    <details className="rounded-lg border border-border/60 px-3 py-2 text-xs text-muted-foreground">
      <summary className="cursor-pointer">{t('agent.steps', { count: pasos.length })}</summary>
      <ul className="mt-2 space-y-2">
        {pasos.map(p => (
          <li key={p.id} className="space-y-1">
            <div><span className="font-medium text-foreground">{p.nombre}</span> <span className="font-mono">{p.detalle}</span></div>
            {p.salida && <pre className={cn('max-h-40 overflow-auto whitespace-pre-wrap rounded bg-muted/60 p-2 font-mono', p.error && 'text-destructive')}>{p.salida}</pre>}
          </li>
        ))}
      </ul>
    </details>
  )
}

export function ChatAgente() {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [activa, setActiva] = useState<string | null>(null)
  const [mensajes, setMensajes] = useState<Mensaje[]>([])
  const [motor, setMotor] = useState<MotorId>('claude')
  const [modelo, setModelo] = useState('')
  const [cwd, setCwd] = useState('')
  const [permitirTodo, setPermitirTodo] = useState(false)
  const [texto, setTexto] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const finRef = useRef<HTMLDivElement>(null)

  const motores = useQuery({
    queryKey: ['agente', 'motores'],
    queryFn: () => apiFetch<{ motores: Motor[]; proyectos: string[] }>(`${base}/motores`),
    retry: false,
  })
  const lista = useQuery({
    queryKey: ['agente', 'conversaciones'],
    queryFn: () => apiFetch<{ conversaciones: Resumen[] }>(`${base}/conversaciones`),
    enabled: motores.isSuccess,
  })
  const conversacion = useQuery({
    queryKey: ['agente', 'conversacion', activa],
    queryFn: () => apiFetch<Conversacion>(`${base}/conversaciones/${activa}`),
    enabled: !!activa && !trabajando,
  })
  const limites = useQuery({ queryKey: ['labcron', 'limites'], queryFn: () => apiFetch<Limites>('/api/labcron/limites'), enabled: motores.isSuccess })

  useEffect(() => { if (conversacion.data && !trabajando) setMensajes(conversacion.data.mensajes) }, [conversacion.data, trabajando])
  useEffect(() => { finRef.current?.scrollIntoView({ block: 'end' }) }, [mensajes])
  useEffect(() => {
    const disponibles = motores.data?.motores.filter(m => m.disponible) ?? []
    if (disponibles.length && !disponibles.some(m => m.id === motor)) setMotor(disponibles[0].id)
    if (!cwd && motores.data?.proyectos.length) setCwd(motores.data.proyectos[0])
  }, [motores.data, motor, cwd])

  if (motores.isError) {
    const status = (motores.error as ApiError).status
    return <p className="m-auto max-w-md p-6 text-center text-sm text-muted-foreground">{status === 403 ? t('agent.onlyLocal') : t('agent.loadError')}</p>
  }

  const actual = activa ? lista.data?.conversaciones.find(c => c.id === activa) ?? conversacion.data : undefined
  const motorElegido = motores.data?.motores.find(m => m.id === motor)
  const motorLimites = (actual?.motor ?? motor) === 'codex' ? limites.data?.codex : (actual?.motor ?? motor) === 'claude' ? limites.data?.claude : undefined

  const nueva = () => { setActiva(null); setMensajes([]); setTexto('') }
  const borrar = async (id: string) => {
    await apiFetch(`${base}/conversaciones/${id}`, { method: 'DELETE' }).catch(() => {})
    if (id === activa) nueva()
    void queryClient.invalidateQueries({ queryKey: ['agente', 'conversaciones'] })
  }
  const detener = () => { if (activa) void apiFetch(`${base}/detener/${activa}`, { method: 'POST' }).catch(() => {}) }
  const enviar = async () => {
    const mensaje = texto.trim()
    if (!mensaje || trabajando) return
    if (!activa && (!cwd || (motor === 'router' && !modelo))) return
    setTexto('')
    setTrabajando(true)
    const ahora = new Date().toISOString()
    setMensajes(m => [...m, { rol: 'usuario', texto: mensaje, pasos: [], fecha: ahora }, { rol: 'agente', texto: '', pasos: [], fecha: ahora }])
    const cuerpo = activa
      ? { conversacionId: activa, mensaje, permitirTodo }
      : { motor, ...(motor === 'router' ? { modelo } : {}), cwd, mensaje, permitirTodo }
    try {
      await enviarTurno(cuerpo, e => {
        if (e.tipo === 'conversacion') { setActiva(e.id); return }
        setMensajes(m => [...m.slice(0, -1), aplicar(m[m.length - 1], e)])
      })
    } catch (err) {
      setMensajes(m => [...m.slice(0, -1), { ...m[m.length - 1], error: (err as Error).message }])
    } finally {
      setTrabajando(false)
      void queryClient.invalidateQueries({ queryKey: ['agente'] })
    }
  }

  const etiquetaMotor = (id: MotorId) => t(`agent.engine.${id}`)
  const selectCls = 'h-9 rounded-md border border-input bg-background px-2 text-sm'

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <aside className="flex w-64 shrink-0 flex-col border-r border-border/60">
        <div className="p-3"><Button className="w-full" variant="outline" onClick={nueva}><Plus className="size-4" />{t('agent.new')}</Button></div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 text-sm">
          {lista.data?.conversaciones.map(c => (
            <li key={c.id} className={cn('group flex items-center gap-1 rounded-md px-2 py-1.5 hover:bg-muted/60', c.id === activa && 'bg-muted')}>
              <button className="min-w-0 flex-1 truncate text-left" onClick={() => setActiva(c.id)} title={c.cwd}>
                {c.enCurso && <span className="me-1 inline-block size-2 rounded-full bg-emerald-500" />}{c.titulo}
              </button>
              <button aria-label={t('agent.delete')} className="opacity-0 group-hover:opacity-100" onClick={() => void borrar(c.id)}><Trash2 className="size-3.5" /></button>
            </li>
          ))}
        </ul>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-2 text-sm">
          {actual ? (
            <span className="text-muted-foreground">
              {etiquetaMotor(actual.motor)}{actual.modelo ? ` · ${actual.modelo}` : ''} · <span title={actual.cwd}>{nombreCarpeta(actual.cwd)}</span>
            </span>
          ) : (
            <>
              <label className="flex items-center gap-1">{t('agent.engineLabel')}
                <select aria-label={t('agent.engineLabel')} className={selectCls} value={motor} onChange={e => setMotor(e.target.value as MotorId)}>
                  {motores.data?.motores.map(m => (
                    <option key={m.id} value={m.id} disabled={!m.disponible}>
                      {etiquetaMotor(m.id)}{m.disponible ? '' : ` — ${t(`agent.reason.${m.motivo ?? 'no-instalado'}`)}`}
                    </option>
                  ))}
                </select>
              </label>
              {motor === 'router' && (
                <select aria-label={t('agent.modelLabel')} className={selectCls} value={modelo} onChange={e => setModelo(e.target.value)}>
                  <option value="">{t('agent.pickModel')}</option>
                  {motorElegido?.modelos?.map(m => <option key={m.id} value={m.id}>{m.nombre}</option>)}
                </select>
              )}
              <label className="flex items-center gap-1">{t('agent.projectLabel')}
                <select aria-label={t('agent.projectLabel')} className={cn(selectCls, 'max-w-56')} value={cwd} onChange={e => setCwd(e.target.value)}>
                  {motores.data?.proyectos.map(p => <option key={p} value={p} title={p}>{nombreCarpeta(p)}</option>)}
                </select>
              </label>
            </>
          )}
          <label className="flex items-center gap-1 text-xs text-muted-foreground" title={t('agent.allowAllHint')}>
            <input type="checkbox" checked={permitirTodo} onChange={e => setPermitirTodo(e.target.checked)} />{t('agent.allowAll')}
          </label>
          {motorLimites?.disponible && (
            <span className="ms-auto text-xs text-muted-foreground">
              {t('agent.limits', { cinco: Math.round(motorLimites.cincoHoras?.usado ?? 0), semana: Math.round(motorLimites.semanal?.usado ?? 0) })}
            </span>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          <div className="mx-auto w-full max-w-3xl space-y-4">
            {mensajes.length === 0 && (
              <div className="space-y-2 pt-16 text-center">
                <Bot className="mx-auto size-8 text-muted-foreground" />
                <p className="text-base font-medium">{t('agent.emptyTitle')}</p>
                <p className="text-sm text-muted-foreground">{t('agent.emptyDescription')}</p>
              </div>
            )}
            {mensajes.map((m, i) => m.rol === 'usuario' ? (
              <div key={i} className="flex justify-end"><div className="max-w-[80%] whitespace-pre-wrap rounded-2xl bg-muted px-4 py-2 text-sm">{m.texto}</div></div>
            ) : (
              <div key={i} className="space-y-2">
                <Pasos pasos={m.pasos} />
                {m.texto && <Markdown>{m.texto}</Markdown>}
                {trabajando && i === mensajes.length - 1 && !m.error && <p className="animate-pulse text-xs text-muted-foreground">{t('agent.working')}</p>}
                {m.error && <p className="text-sm text-destructive">{m.error === 'detenido' ? t('agent.stopped') : m.error}</p>}
                {(m.tokens != null || m.costo != null) && (
                  <p className="text-xs text-muted-foreground">
                    {m.tokens != null && t('agent.tokens', { count: m.tokens })}{m.costo != null && ` · US$ ${m.costo.toFixed(4)}`}
                  </p>
                )}
              </div>
            ))}
            <div ref={finRef} />
          </div>
        </div>

        <div className="border-t border-border/60 p-4">
          <div className="mx-auto flex w-full max-w-3xl items-end gap-2">
            <Textarea
              aria-label={t('agent.placeholder')}
              placeholder={t('agent.placeholder')}
              value={texto}
              rows={2}
              onChange={e => setTexto(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void enviar() } }}
            />
            {trabajando ? (
              <Button variant="outline" onClick={detener}><Square className="size-4" />{t('agent.stop')}</Button>
            ) : (
              <Button onClick={() => void enviar()} disabled={!texto.trim() || (!activa && (!cwd || !motorElegido?.disponible || (motor === 'router' && !modelo)))}>
                {t('agent.send')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}