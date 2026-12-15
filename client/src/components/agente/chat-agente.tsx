import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ListTodo, Paperclip, Plus, ScrollText, Shield, Square, Trash2, X } from 'lucide-react'
import { ProyectoAgente } from './proyecto-agente'
import { RobotAnimado } from './robot-animado'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Markdown } from '@/components/markdown'
import { useI18n } from '@/i18n'
import { apiFetch, API_BASE, getToken, type ApiError } from '@/lib/api'
import { enviarTurno, type EventoAgente } from '@/lib/agente-stream'
import { cn } from '@/lib/utils'
import { leerComando, COMANDOS, textoAyuda, textoConsumo, textoEstado, textoPrioridad, textoTareas, duracion } from './comandos-agente'
import { ArchivoAgente } from './archivo-agente'
import { PanelReglas } from './panel-reglas'
import { PanelRegistro } from './panel-registro'
import { queHace, tokensCortos } from './chat-agente-helpers'

type MotorId = 'claude' | 'codex' | 'router' | 'labcron'
type Motor = { id: MotorId; disponible: boolean; motivo?: string; modelos?: { id: string; nombre: string }[] }
type Paso = { id: string; nombre: string; detalle: string; salida?: string; error?: boolean; origen?: 'panel' | 'telegram' | 'regla' }
type Mensaje = { rol: 'usuario' | 'agente' | 'sistema'; texto: string; pasos: Paso[]; costo?: number | null; tokens?: number | null; error?: string; sinCuota?: boolean; fecha: string; permiso?: { id: string; herramienta: string; detalle: string }; adjuntos?: string[]; archivos?: string[] }
type Tarea = { clave: string; repo: string; id: string; agente: string | null; modelo: string | null; estado: 'corriendo' | 'ok' | 'fallo' | 'cortada'; seg: number; tokens: number | null; ultimo: string }
type Resumen = { id: string; titulo: string; motor: MotorId; modelo?: string; cwd: string; actualizada: string; enCurso: boolean; relevoDe?: string; relevoA?: string }
type Conversacion = Resumen & { mensajes: Mensaje[] }
type Ventana = { usado: number }
type Limites = Record<'claude' | 'codex', { disponible: boolean; cincoHoras?: Ventana; semanal?: Ventana }>

const base = '/api/labcron/agente'
const NOMBRES_VISIBLES: Record<string, string> = { 'labcron-llmapi': 'Labcron LLM Router' }
const nombreVisible = (nombre: string) => NOMBRES_VISIBLES[nombre] ?? nombre
const nombreCarpeta = (cwd: string) => nombreVisible(cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd)
const COLOR_TAREA: Record<Tarea['estado'], string> = {
  corriendo: 'bg-emerald-500', ok: 'bg-muted-foreground', fallo: 'bg-red-500', cortada: 'bg-amber-500',
}

function aplicar(m: Mensaje, e: EventoAgente): Mensaje {
  switch (e.tipo) {
    case 'texto': return { ...m, texto: m.texto + e.texto }
    case 'herramienta': return { ...m, pasos: [...m.pasos, { id: e.id, nombre: e.nombre, detalle: e.detalle }] }
    case 'salida': return { ...m, pasos: m.pasos.map(p => (p.id === e.id ? { ...p, salida: e.texto, error: e.error } : p)) }
    case 'permiso': return e.auto ? m : { ...m, permiso: { id: e.id, herramienta: e.herramienta, detalle: e.detalle } }
    case 'permiso-respondido': return {
      ...m,
      permiso: m.permiso?.id === e.id ? undefined : m.permiso,
      pasos: [...m.pasos, {
        id: `permiso-${e.id}`, nombre: 'permiso', detalle: m.permiso?.id === e.id ? `${m.permiso.herramienta}: ${m.permiso.detalle}` : '',
        salida: e.aprobado ? 'aprobado' : 'rechazado', error: !e.aprobado, origen: e.origen,
      }],
    }
    case 'sin-cuota': return { ...m, sinCuota: true }
    case 'fin': return { ...m, costo: e.costo, tokens: e.tokens, permiso: undefined }
    case 'error': return { ...m, error: e.mensaje, permiso: undefined }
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
            <div><span className="font-medium text-foreground">{p.nombre === 'permiso' ? t('agent.permissionStep') : p.nombre}</span> <span className="font-mono">{p.detalle}</span>{p.origen && <span className="ms-1 text-muted-foreground">({t(`agent.origin.${p.origen}`)})</span>}</div>
            {p.salida && <pre className={cn('max-h-40 overflow-auto whitespace-pre-wrap rounded bg-muted/60 p-2 font-mono', p.error && 'text-destructive')}>{p.nombre === 'permiso' ? (p.salida === 'aprobado' ? t('agent.permissionApproved') : t('agent.permissionRejected')) : p.salida}</pre>}
          </li>
        ))}
      </ul>
    </details>
  )
}

const agrupar = (lista: Resumen[]) =>
  lista.reduce<Record<string, Resumen[]>>((grupos, c) => { (grupos[c.cwd] ??= []).push(c); return grupos }, {})

export function ChatAgente() {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [activa, setActiva] = useState<string | null>(null)
  const [mensajes, setMensajes] = useState<Mensaje[]>([])
  const [motor, setMotor] = useState<MotorId>('claude')
  const [modelo, setModelo] = useState('')
  const [cwd, setCwd] = useState('')
  // Por defecto el agente trabaja sin preguntar (las reglas del proyecto siguen bloqueando lo prohibido). Se recuerda la elección.
  const [permitirTodo, setPermitirTodoEstado] = useState(() => {
    try { return localStorage.getItem('agente.permitirTodo') !== '0' } catch { return true }
  })
  const setPermitirTodo = (v: boolean) => {
    setPermitirTodoEstado(v)
    try { localStorage.setItem('agente.permitirTodo', v ? '1' : '0') } catch { /* sin almacenamiento */ }
  }
  const [texto, setTexto] = useState('')
  const [adjuntos, setAdjuntos] = useState<{ nombre: string; ruta: string }[]>([])
  const [subiendo, setSubiendo] = useState(false)
  const archivoRef = useRef<HTMLInputElement>(null)
  // Conversaciones con un turno transmitiéndose desde este panel, y si hay una nueva todavía sin id.
  const [enVivo, setEnVivo] = useState<Set<string>>(() => new Set())
  const [creando, setCreando] = useState(false)
  // Mensajes escritos mientras el agente trabaja: se envían solos, en orden, cuando termina el turno.
  const [cola, setCola] = useState<Record<string, string[]>>({})
  const activaRef = useRef<string | null>(null)
  useEffect(() => { activaRef.current = activa }, [activa])
  type PanelDerecho = 'tareas' | 'registro' | 'reglas'
  const [panel, setPanel] = useState<PanelDerecho | null>(() => {
    try {
      const v = localStorage.getItem('agente.panel')
      return v === 'registro' || v === 'reglas' || v === 'tareas' ? v : v === 'ninguno' ? null : 'tareas'
    } catch { return 'tareas' }
  })
  const elegirPanel = (p: PanelDerecho) => setPanel(actualPanel => {
    const nuevo = actualPanel === p ? null : p
    try { localStorage.setItem('agente.panel', nuevo ?? 'ninguno') } catch { /* sin almacenamiento */ }
    return nuevo
  })
  const { locale } = useI18n()
  const finRef = useRef<HTMLDivElement>(null)

  const motores = useQuery({
    queryKey: ['agente', 'motores'],
    queryFn: () => apiFetch<{ motores: Motor[]; proyectos: string[]; sinProyecto?: string }>(`${base}/motores`),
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
    enabled: !!activa && !enVivo.has(activa),
    refetchInterval: q => (q.state.data?.enCurso ? 3000 : false),
  })
  const trabajando = activa ? enVivo.has(activa) || !!conversacion.data?.enCurso : creando
  const limites = useQuery({ queryKey: ['labcron', 'limites'], queryFn: () => apiFetch<Limites>('/api/labcron/limites'), enabled: motores.isSuccess })
  const tareas = useQuery({
    queryKey: ['agente', 'tareas'],
    queryFn: () => apiFetch<{ tareas: Tarea[] }>(`${base}/tareas`),
    enabled: motores.isSuccess && panel === 'tareas',
    refetchInterval: 5000,
  })
  const skills = useQuery({
    queryKey: ['agente', 'skills', motor === 'codex' ? 'codex' : 'claude'],
    queryFn: () => apiFetch<{ skills: { nombre: string; descripcion: string }[] }>(`${base}/skills?motor=${motor === 'codex' ? 'codex' : 'claude'}`),
    enabled: motores.isSuccess,
    staleTime: 60_000,
  })

  useEffect(() => {
    if (conversacion.data && !(activa && enVivo.has(activa))) setMensajes(conversacion.data.mensajes)
  }, [conversacion.data, activa, enVivo])
  useEffect(() => { finRef.current?.scrollIntoView({ block: 'end' }) }, [mensajes])
  useEffect(() => {
    const disponibles = motores.data?.motores.filter(m => m.disponible) ?? []
    if (disponibles.length && !disponibles.some(m => m.id === motor)) setMotor(disponibles[0].id)
    // Sin proyecto elegido, empieza en «Sin proyecto» (tareas sueltas) o, si no hay, en el primero de la lista.
    if (!cwd && motores.data) setCwd(motores.data.sinProyecto ?? motores.data.proyectos[0] ?? '')
  }, [motores.data, motor, cwd])
  // Al terminar el turno de la conversación abierta, manda el siguiente mensaje en cola.
  useEffect(() => {
    if (!activa || trabajando || !cola[activa]?.length) return
    const [siguiente, ...resto] = cola[activa]
    setCola(c => ({ ...c, [activa]: resto }))
    void correrTurno({ conversacionId: activa, mensaje: siguiente, permitirTodo }, siguiente)
  }, [activa, trabajando, cola]) // eslint-disable-line react-hooks/exhaustive-deps
  if (motores.isError) {
    const status = (motores.error as ApiError).status
    return <p className="m-auto max-w-md p-6 text-center text-sm text-muted-foreground">{status === 403 ? t('agent.onlyLocal') : t('agent.loadError')}</p>
  }

  const actual = activa ? lista.data?.conversaciones.find(c => c.id === activa) ?? conversacion.data : undefined
  const motorElegido = motores.data?.motores.find(m => m.id === motor)
  const motorLimites = (actual?.motor ?? motor) === 'codex' ? limites.data?.codex : (actual?.motor ?? motor) === 'claude' ? limites.data?.claude : undefined

  const usoMaximo = Math.max(motorLimites?.cincoHoras?.usado ?? 0, motorLimites?.semanal?.usado ?? 0)
  const otrosMotores = (motores.data?.motores ?? []).filter(m => m.disponible && (m.id !== actual?.motor || m.id === 'router'))

  const nueva = () => { activaRef.current = null; setActiva(null); setMensajes([]); setTexto('') }
  const borrar = async (id: string) => {
    await apiFetch(`${base}/conversaciones/${id}`, { method: 'DELETE' }).catch(() => {})
    if (id === activa) nueva()
    void queryClient.invalidateQueries({ queryKey: ['agente', 'conversaciones'] })
  }
  const detener = () => { if (activa) void apiFetch(`${base}/detener/${activa}`, { method: 'POST' }).catch(() => {}) }
  const responderPermiso = async (permisoId: string, aprobar: boolean) => {
    if (!activa) return
    await apiFetch(`${base}/permiso/${activa}`, { method: 'POST', body: JSON.stringify({ permisoId, aprobar }) }).catch(() => {})
    void queryClient.invalidateQueries({ queryKey: ['agente', 'conversacion', activa] })
  }
  const agregarSistema = (texto: string) =>
    setMensajes(m => [...m, { rol: 'sistema', texto, pasos: [], fecha: new Date().toISOString() }])
  const ejecutarComando = async (comando: ReturnType<typeof leerComando>) => {
    try {
      switch (comando) {
        case 'estado': {
          const [revision, agotados] = await Promise.all([
            apiFetch<Parameters<typeof textoEstado>[1]>('/api/labcron/orquestador-revision'),
            apiFetch<{ agotados: Parameters<typeof textoEstado>[2] }>('/api/labcron/orquestador-agotados'),
          ])
          agregarSistema(textoEstado(t, revision, agotados.agotados, locale)); break
        }
        case 'tareas': agregarSistema(textoTareas(t, (await apiFetch<{ tareas: Tarea[] }>(`${base}/tareas`)).tareas)); break
        case 'consumo': {
          const c = await apiFetch<{ hoy: Parameters<typeof textoConsumo>[1]; semana: Parameters<typeof textoConsumo>[2] }>(`${base}/consumo`)
          agregarSistema(textoConsumo(t, c.hoy, c.semana)); break
        }
        case 'prioridad': agregarSistema(textoPrioridad(t, (await apiFetch<{ agentes: Parameters<typeof textoPrioridad>[1] }>('/api/labcron/orquestador-prioridad')).agentes)); break
        case 'detener': if (trabajando) detener(); else agregarSistema(t('agent.cmd.nothingToStop')); break
        default: agregarSistema(textoAyuda(t))
      }
    } catch (err) {
      agregarSistema(t('agent.cmd.failed', { error: (err as Error).message }))
    }
  }
  const correrTurno = async (cuerpo: Record<string, unknown>, mensaje: string) => {
    let id = typeof cuerpo.conversacionId === 'string' ? cuerpo.conversacionId : null
    const marcar = (valor: boolean) => setEnVivo(s => {
      const n = new Set(s)
      if (id) { if (valor) n.add(id); else n.delete(id) }
      return n
    })
    if (id) marcar(true); else setCreando(true)
    const ahora = new Date().toISOString()
    setMensajes(m => [...m, { rol: 'usuario', texto: mensaje, pasos: [], fecha: ahora, adjuntos: Array.isArray(cuerpo.adjuntos) ? cuerpo.adjuntos as string[] : undefined }, { rol: 'agente', texto: '', pasos: [], fecha: ahora }])
    // Solo se pinta si esta conversación sigue abierta; si el usuario cambió de chat, el servidor la guarda igual.
    const aLaVista = () => activaRef.current === id
    try {
      await enviarTurno(cuerpo, e => {
        if (e.tipo === 'conversacion') {
          const eraNueva = id === null
          id = e.id
          marcar(true)
          setCreando(false)
          if (eraNueva && activaRef.current === null) { activaRef.current = e.id; setActiva(e.id) }
          return
        }
        if (aLaVista()) setMensajes(m => [...m.slice(0, -1), aplicar(m[m.length - 1], e)])
      })
    } catch (err) {
      if (aLaVista()) setMensajes(m => [...m.slice(0, -1), { ...m[m.length - 1], error: (err as Error).message }])
    } finally {
      marcar(false)
      setCreando(false)
      void queryClient.invalidateQueries({ queryKey: ['agente'] })
    }
  }
  const subir = async (archivos: FileList | File[]) => {
    setSubiendo(true)
    try {
      for (const archivo of [...archivos].slice(0, 10 - adjuntos.length)) {
        const token = getToken()
        const res = await fetch(`${API_BASE}${base}/adjuntos?nombre=${encodeURIComponent(archivo.name)}`, {
          method: 'POST', body: archivo,
          headers: { 'Content-Type': 'application/octet-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        })
        if (!res.ok) { agregarSistema(t('agent.uploadFailed', { nombre: archivo.name })); continue }
        const { ruta } = await res.json() as { ruta: string }
        setAdjuntos(a => [...a, { nombre: archivo.name, ruta }])
      }
    } finally {
      setSubiendo(false)
    }
  }
  const esSkill = (mensaje: string) => skills.data?.skills.some(s => `/${s.nombre}` === mensaje.trim()) ?? false
  const enviar = async () => {
    const mensaje = texto.trim()
    if (!mensaje) return
    const comando = leerComando(mensaje)
    if (comando && !(comando === 'desconocido' && esSkill(mensaje))) { setTexto(''); void ejecutarComando(comando); return }
    if (trabajando) {
      if (!activa) return
      setTexto('')
      setCola(c => ({ ...c, [activa]: [...(c[activa] ?? []), mensaje] }))
      return
    }
    if (!activa && (!cwd || (motor === 'router' && !modelo))) return
    setTexto('')
    const rutas = adjuntos.map(a => a.ruta); setAdjuntos([])
    await correrTurno(activa
      ? { conversacionId: activa, mensaje, permitirTodo, adjuntos: rutas }
      : { motor, ...(motor === 'router' ? { modelo } : {}), cwd, mensaje, permitirTodo, adjuntos: rutas }, mensaje)
  }
  // Relevo: otra cuenta retoma la conversación en la misma carpeta (lee ESTADO.md y lo último que se habló).
  const seguirCon = async (nuevoMotor: MotorId, nuevoModelo?: string) => {
    if (!actual || trabajando) return
    try {
      const { mensaje } = await apiFetch<{ mensaje: string }>(`${base}/relevo/${actual.id}`)
      const cuerpo = { motor: nuevoMotor, ...(nuevoModelo ? { modelo: nuevoModelo } : {}), cwd: actual.cwd, mensaje, permitirTodo, relevoDe: actual.id }
      setActiva(null)
      activaRef.current = null
      setMensajes([])
      await correrTurno(cuerpo, mensaje)
    } catch (err) {
      agregarSistema(t('agent.cmd.failed', { error: (err as Error).message }))
    }
  }
  const prepararRelevo = () => {
    if (!activa || trabajando) return
    const mensaje = t('agent.prepareHandoffPrompt')
    void correrTurno({ conversacionId: activa, mensaje, permitirTodo }, mensaje)
  }

  const etiquetaMotor = (id: MotorId) => t(`agent.engine.${id}`)
  const selectCls = 'h-9 rounded-md border border-input bg-background px-2 text-sm'
  const OpcionesRelevo = () => {
    const motoresSinLabcron = otrosMotores.filter(m => m.id !== 'labcron');
    const labcron = otrosMotores.find(m => m.id === 'labcron');
    return (
      <div className="flex flex-wrap gap-2">
        {motoresSinLabcron.flatMap(m => m.id === 'router'
          ? (m.modelos ?? []).filter(x => x.id !== actual?.modelo).map(x => (
            <Button key={`router-${x.id}`} size="sm" variant="outline" onClick={() => void seguirCon('router', x.id)}>{x.nombre}</Button>
          ))
          : [<Button key={m.id} size="sm" variant="outline" onClick={() => void seguirCon(m.id)}>{etiquetaMotor(m.id)}</Button>])}
        {labcron && <Button key="labcron" size="sm" variant="outline" onClick={() => void seguirCon('labcron')}>{etiquetaMotor('labcron')}</Button>}
        {!otrosMotores.length && <span className="text-xs text-muted-foreground">{t('agent.noOtherEngine')}</span>}
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <aside className="flex w-64 shrink-0 flex-col border-r border-border/60">
        <div className="p-3"><Button className="w-full" variant="outline" onClick={nueva}><Plus className="size-4" />{t('agent.new')}</Button></div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 text-sm">
          {Object.entries(agrupar(lista.data?.conversaciones ?? [])).map(([carpeta, convs]) => (
            <li key={carpeta}>
              <p className="px-2 pb-1 pt-3 text-xs font-medium text-muted-foreground" title={carpeta}>{carpeta === motores.data?.sinProyecto ? t('agent.project.none') : nombreCarpeta(carpeta)}</p>
              <ul>
                {convs.map(c => (
                  <li key={c.id} className={cn('group flex items-center gap-1 rounded-md px-2 py-1.5 hover:bg-muted/60', c.id === activa && 'bg-muted')}>
                    <button className="min-w-0 flex-1 truncate text-left" onClick={() => setActiva(c.id)} title={c.cwd}>
                      {(c.enCurso || enVivo.has(c.id)) && <span className="me-1 inline-block size-2 animate-pulse rounded-full bg-emerald-500" />}{c.titulo}
                    </button>
                    <button aria-label={t('agent.delete')} className="opacity-0 group-hover:opacity-100" onClick={() => void borrar(c.id)}><Trash2 className="size-3.5" /></button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-2 text-sm">
          {actual ? (
            <>
              <span className="text-muted-foreground">
                {etiquetaMotor(actual.motor)}{actual.modelo ? ` · ${actual.modelo}` : ''} · {actual.cwd === motores.data?.sinProyecto ? t('agent.project.none') : nombreCarpeta(actual.cwd)}
              </span>
              {actual.relevoDe && (
                <button className="ms-2 text-xs text-primary underline" onClick={() => setActiva(actual.relevoDe!)}>{t('agent.continuesFrom')}</button>
              )}
            </>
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
                <ProyectoAgente cwd={cwd} setCwd={setCwd} proyectos={motores.data?.proyectos ?? []} sinProyecto={motores.data?.sinProyecto} className={selectCls} />
              </label>
            </>
          )}
          <label className="flex items-center gap-1 text-xs text-muted-foreground" title={t('agent.allowAllHint')}>
            <input type="checkbox" checked={permitirTodo} onChange={e => setPermitirTodo(e.target.checked)} />{t('agent.allowAll')}
            {(actual?.motor ?? motor) === 'codex' && !permitirTodo && <span className="text-xs text-muted-foreground">{t('agent.codexNoApprovals')}</span>}
          </label>
          {motorLimites?.disponible && (
            <span className="ms-auto text-xs text-muted-foreground">
              {t('agent.limits', { cinco: Math.round(motorLimites.cincoHoras?.usado ?? 0), semana: Math.round(motorLimites.semanal?.usado ?? 0) })}
            </span>
          )}
          {([['tareas', ListTodo, 'agent.tasks'], ['registro', ScrollText, 'agent.log.title'], ['reglas', Shield, 'agent.rules.title']] as const).map(([p, Icono, clave]) => (
            <Button key={p} size="sm" variant={panel === p ? 'secondary' : 'ghost'} aria-pressed={panel === p} aria-label={t(clave)} title={t(clave)} onClick={() => elegirPanel(p)}>
              <Icono className="size-4" />
            </Button>
          ))}
        </div>

        {actual && !actual.relevoA && usoMaximo >= 90 && (
          <div className="space-y-2 border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm">
            <p>{t('agent.lowQuota', { motor: etiquetaMotor(actual.motor), uso: Math.round(usoMaximo) })}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={prepararRelevo} disabled={trabajando}>{t('agent.prepareHandoff')}</Button>
              <span className="text-xs text-muted-foreground">{t('agent.continueWith')}</span>
              <OpcionesRelevo />
            </div>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          <div className="mx-auto w-full max-w-3xl space-y-4">
            {mensajes.length === 0 && (
              <div className="space-y-2 pt-16 text-center">
                <RobotAnimado className="mx-auto size-12 text-primary" />
                <p className="text-base font-medium">{t('agent.emptyTitle')}</p>
                <p className="text-sm text-muted-foreground">{t('agent.emptyDescription')}</p>
              </div>
            )}
            {mensajes.map((m, i) => m.rol === 'sistema' ? (
              <div key={i} className="rounded-xl border border-border/60 bg-muted/30 px-4 py-3"><Markdown>{m.texto}</Markdown></div>
            ) : m.rol === 'usuario' ? (
              <div key={i} className="flex justify-end">
                <div className="max-w-[80%] space-y-1 rounded-2xl bg-muted px-4 py-2 text-sm">
                  <div className="whitespace-pre-wrap">{m.texto}</div>
                  {m.adjuntos?.length ? (
                    <div className="flex flex-wrap gap-1 text-xs text-muted-foreground">
                      {m.adjuntos.map(a => <span key={a} className="rounded bg-background/60 px-1.5 py-0.5" title={a}>📎 {a.split(/[\\/]/).pop()?.replace(/^\d+-/, '')}</span>)}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <div key={i} className="space-y-2">
                <Pasos pasos={m.pasos} />
                {m.texto && <Markdown>{m.texto}</Markdown>}
                {activa && m.archivos?.length ? (
                  <div className="grid gap-3">
                    {m.archivos.map(r => <ArchivoAgente key={r} conversacion={activa} ruta={r} />)}
                  </div>
                ) : null}
                {m.permiso && (
                  <div className="space-y-2 rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm">
                    <p>{t('agent.permissionAsk', { herramienta: m.permiso.herramienta })}</p>
                    <p className="break-all font-mono text-xs text-muted-foreground">{m.permiso.detalle}</p>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => void responderPermiso(m.permiso!.id, true)}><Check className="size-4" />{t('agent.approve')}</Button>
                      <Button size="sm" variant="outline" onClick={() => void responderPermiso(m.permiso!.id, false)}><X className="size-4" />{t('agent.reject')}</Button>
                    </div>
                  </div>
                )}
                {trabajando && i === mensajes.length - 1 && !m.error && !m.permiso && (() => {
                  const ahora = queHace(m.pasos)
                  const detalle = !ahora ? '' : 'agente' in ahora ? t('agent.workingAgent', { agente: ahora.agente, tarea: ahora.tarea }) : ahora.paso
                  return <p className="animate-pulse text-xs text-muted-foreground">{t('agent.working')}{detalle && <span className="font-mono"> · {detalle}</span>}</p>
                })()}
                {m.error && <p className="text-sm text-destructive">{m.error === 'detenido' ? t('agent.stopped') : m.error}</p>}
                {m.sinCuota && i === mensajes.length - 1 && !trabajando && (
                  actual?.relevoA ? (
                    <button className="text-sm text-primary underline" onClick={() => setActiva(actual.relevoA!)}>{t('agent.continuedIn')}</button>
                  ) : (
                    <div className="space-y-2 rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm">
                      <p>{t('agent.outOfQuota', { motor: etiquetaMotor(actual?.motor ?? motor) })}</p>
                      <OpcionesRelevo />
                    </div>
                  )
                )}
                {/* Sin costo: con suscripción no se cobra y con el router Claude Code no sabe el precio real. */}
                {m.tokens != null && <p className="text-xs text-muted-foreground">{t('agent.tokens', { count: m.tokens })}</p>}
              </div>
            ))}
            <div ref={finRef} />
          </div>
        </div>

        <div className="border-t border-border/60 p-4">
          <div className="relative mx-auto flex w-full max-w-3xl items-end gap-2">
            {texto.startsWith('/') && !texto.includes(' ') && (
              <ul className="absolute bottom-full left-0 mb-2 max-h-72 w-80 overflow-y-auto rounded-lg border border-border/60 bg-popover p-1 text-sm shadow-md">
                {COMANDOS.filter(c => `/${c}`.startsWith(texto)).map(c => (
                  <li key={c}>
                    <button className="w-full rounded px-2 py-1 text-left hover:bg-muted" onClick={() => setTexto(`/${c}`)}>
                      <span className="font-mono">/{c}</span> <span className="text-xs text-muted-foreground">{t(`agent.cmd.help.${c}`)}</span>
                    </button>
                  </li>
                ))}
                {skills.data?.skills.filter(s => `/${s.nombre}`.startsWith(texto)).map(s => (
                  <li key={`skill-${s.nombre}`}>
                    <button className="w-full rounded px-2 py-1 text-left hover:bg-muted" onClick={() => setTexto(`/${s.nombre} `)} title={s.descripcion}>
                      <span className="font-mono">/{s.nombre}</span> <span className="text-xs text-muted-foreground">{t('agent.skill')}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <input ref={archivoRef} type="file" multiple hidden onChange={e => { if (e.target.files) void subir(e.target.files); e.target.value = '' }} />
            <Button variant="ghost" size="icon" aria-label={t('agent.attach')} disabled={subiendo || adjuntos.length >= 10} onClick={() => archivoRef.current?.click()}>
              <Paperclip className="size-4" />
            </Button>
            {activa && !!cola[activa]?.length && (
              <ul className="mx-auto mb-1 w-full max-w-3xl space-y-1 text-xs" aria-label={t('agent.queued')}>
                {cola[activa].map((m, i) => (
                  <li key={`${i}-${m}`} className="flex items-center gap-2 rounded bg-muted px-2 py-1">
                    <span className="text-muted-foreground">{t('agent.queued')}</span>
                    <span className="min-w-0 flex-1 truncate">{m}</span>
                    <button aria-label={t('agent.removeQueued')} onClick={() => setCola(c => ({ ...c, [activa]: c[activa].filter((_, j) => j !== i) }))}><X className="size-3" /></button>
                  </li>
                ))}
              </ul>
            )}
            <Textarea
              aria-label={t('agent.placeholder')}
              placeholder={t('agent.placeholder')}
              value={texto}
              rows={2}
              onChange={e => setTexto(e.target.value)}
              onPaste={e => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); void subir(files) } }}
              onDrop={e => { if (e.dataTransfer.files.length) { e.preventDefault(); void subir(e.dataTransfer.files) } }}
              onDragOver={e => e.preventDefault()}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void enviar() } }}
            />
            <div className="flex flex-col gap-1">
              <Button onClick={() => void enviar()} disabled={!texto.trim() || (!activa && (trabajando || !cwd || !motorElegido?.disponible || (motor === 'router' && !modelo)))}>
                {trabajando ? t('agent.queue') : t('agent.send')}
              </Button>
              {trabajando && <Button variant="outline" onClick={detener}><Square className="size-4" />{t('agent.stop')}</Button>}
            </div>
            {(adjuntos.length > 0 || subiendo) && (
              <div className="mx-auto mt-2 flex w-full max-w-3xl flex-wrap gap-1 text-xs">
                {adjuntos.map(a => (
                  <span key={a.ruta} className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5">
                    📎 {a.nombre}
                    <button aria-label={t('agent.removeAttachment', { nombre: a.nombre })} onClick={() => setAdjuntos(l => l.filter(x => x.ruta !== a.ruta))}><X className="size-3" /></button>
                  </span>
                ))}
                {subiendo && <span className="animate-pulse text-muted-foreground">{t('agent.uploading')}</span>}
              </div>
            )}
          </div>
        </div>
      </div>
      {panel && (
        <aside className="flex w-72 shrink-0 flex-col border-l border-border/60" aria-label={t(panel === 'tareas' ? 'agent.tasks' : panel === 'registro' ? 'agent.log.title' : 'agent.rules.title')}>
          <p className="border-b border-border/60 px-3 py-2 text-sm font-medium">
            {t(panel === 'tareas' ? 'agent.tasks' : panel === 'registro' ? 'agent.log.title' : 'agent.rules.title')}
            {panel === 'reglas' && (actual?.cwd ?? cwd) && <span className="ms-1 font-normal text-muted-foreground">· {nombreCarpeta(actual?.cwd ?? cwd)}</span>}
          </p>
          {panel === 'tareas' && (
            <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3 text-xs">
              {!tareas.data?.tareas.length && <li className="text-muted-foreground">{t('agent.cmd.noTasks')}</li>}
              {tareas.data?.tareas.map(x => (
                <li key={x.clave} className="space-y-0.5 rounded-lg border border-border/60 p-2">
                  <div className="flex items-center gap-1.5">
                    <span className={cn('inline-block size-2 rounded-full', COLOR_TAREA[x.estado], x.estado === 'corriendo' && 'animate-pulse')} />
                    <span className="font-medium">{x.id}</span>
                    <span className="truncate text-muted-foreground" title={x.repo}>{nombreVisible(x.repo)}</span>
                    <span className="ms-auto text-muted-foreground">{duracion(x.seg)}</span>
                  </div>
                  <div className="truncate text-muted-foreground">{[x.agente, x.modelo].filter(Boolean).join(' · ')}{x.tokens != null ? ` · ${tokensCortos(x.tokens, locale)} tokens` : ''}</div>
                  <div className="truncate text-muted-foreground" title={x.ultimo}>{t(`agent.taskState.${x.estado}`)} — {x.ultimo}</div>
                </li>
              ))}
            </ul>
          )}
          {panel === 'registro' && <PanelRegistro cwd={actual?.cwd ?? cwd} abrir={id => setActiva(id)} />}
          {panel === 'reglas' && <PanelReglas cwd={actual?.cwd ?? cwd} />}
        </aside>
      )}
    </div>
  )
}
