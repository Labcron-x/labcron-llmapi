import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Loader2, Play, RefreshCw, TerminalSquare, Zap } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { copyText } from '@/lib/clipboard'
import { toast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/page-header'

// Orquestador Labcron: qué hacer cuando se acaban los tokens de Claude.
//  1) Suscripción: seguir la MISMA conversación de Claude Code con los modelos gratis del router (un clic).
//  2) API key de Anthropic: Claude primero en una cadena propia y los gratis de respaldo, automático.

type Comandos = { bash: string; powershell: string; orquestador: string }
type Sesion = { sessionId: string; cwd: string; updatedAt: string; title: string; mensajes: number; comandos: Comandos }
type Perfil = { id: number; name: string; is_active?: boolean | number }
type FilaPerfil = { model_db_id: number; priority: number; enabled: boolean; platform: string; model_id: string }

const CADENA = 'claude-primero'
const ANTHROPIC_BASE = 'https://api.anthropic.com/v1'

function hace(iso: string): string {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (min < 1) return 'ahora'
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `hace ${h} h`
  return `hace ${Math.round(h / 24)} d`
}

function CopiarBoton({ texto, etiqueta }: { texto: string; etiqueta: string }) {
  const [ok, setOk] = useState(false)
  return (
    <Button size="sm" variant="outline" onClick={() => void copyText(texto).then(r => {
      if (!r) { toast.error('No se pudo copiar'); return }
      setOk(true); toast.success(`${etiqueta} copiado`); setTimeout(() => setOk(false), 1500)
    })}>
      {ok ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {etiqueta}
    </Button>
  )
}

function ContinuarConversacion() {
  const { data, isLoading, refetch, isFetching } = useQuery<{ sessions: Sesion[]; puedeAbrir: boolean }>({
    queryKey: ['labcron', 'claude-sessions'],
    queryFn: () => apiFetch('/api/labcron/claude-sessions'),
  })
  const abrir = useMutation({
    mutationFn: (sessionId: string) => apiFetch<{ cwd: string }>('/api/labcron/claude-continue', { method: 'POST', body: JSON.stringify({ sessionId }) }),
    onSuccess: r => toast.success(`Se abrió una terminal en ${r.cwd} con la conversación y los modelos de Labcron`),
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : String(e)),
  })
  const sesiones = data?.sessions ?? []
  return (
    <section className="rounded-3xl border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <TerminalSquare className="size-5" />
            <h2 className="text-lg font-semibold">Llegué al límite de Claude</h2>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">Suscripción Pro / Max</span>
          </div>
          <p className="mt-1 max-w-[65ch] text-sm text-muted-foreground">
            Elige la conversación que estabas haciendo y pulsa <b className="text-foreground">Seguir con Labcron</b>. Se abre en una
            terminal nueva la <b className="text-foreground">misma conversación, con todo su historial</b>, pero usando los modelos
            gratis del router. Sigues desde donde ibas. Cuando Claude se renueve, vuelve a abrirla con <code className="font-mono">claude --continue</code>.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void refetch()} disabled={isFetching}>
          <RefreshCw className={`size-3.5 ${isFetching ? 'animate-spin' : ''}`} /> Actualizar
        </Button>
      </div>

      <div className="mt-4 space-y-2">
        {isLoading && <div className="text-sm text-muted-foreground"><Loader2 className="mr-1 inline size-4 animate-spin" /> Buscando tus conversaciones…</div>}
        {!isLoading && !sesiones.length && (
          <div className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
            No encontré conversaciones de Claude Code en esta computadora. Aparecen aquí apenas uses Claude Code en una carpeta.
          </div>
        )}
        {sesiones.map(s => (
          <div key={s.sessionId} className="rounded-xl border p-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
              <div className="min-w-0 flex-1">
                <div className="line-clamp-2 text-sm font-medium" title={s.title}>{s.title}</div>
                <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground" title={s.cwd}>
                  {s.cwd} · {s.mensajes} mensaje{s.mensajes === 1 ? '' : 's'} · {hace(s.updatedAt)}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {data?.puedeAbrir && (
                  <Button size="sm" disabled={abrir.isPending} onClick={() => abrir.mutate(s.sessionId)}>
                    {abrir.isPending && abrir.variables === s.sessionId ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
                    Seguir con Labcron
                  </Button>
                )}
                <CopiarBoton texto={s.comandos.orquestador} etiqueta="Comando" />
              </div>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        El botón abre la terminal en esta misma computadora. El comando para copiar usa <code className="font-mono">claude-labcron</code> del
        Orquestador Labcron (también sirve <code className="font-mono">claude-labcron --continue</code> dentro de la carpeta del proyecto).
      </p>
    </section>
  )
}

function ModoAutomatico() {
  const queryClient = useQueryClient()
  const [key, setKey] = useState('')
  const [modelos, setModelos] = useState('')
  const { data: perfiles } = useQuery<Perfil[]>({ queryKey: ['profiles'], queryFn: () => apiFetch('/api/profiles') })
  const cadena = (Array.isArray(perfiles) ? perfiles : []).find(p => p.name === CADENA)

  const activar = useMutation({
    mutationFn: async () => {
      const ids = modelos.split(/[\s,]+/).map(m => m.trim()).filter(Boolean)
      if (!ids.length) throw new Error('Escribe al menos un modelo de Claude (por ejemplo el que usas en tu cuenta).')
      // 1) Registrar Claude como endpoint (compatibilidad OpenAI de Anthropic) con sus modelos.
      const reg = await apiFetch<{ models?: { modelDbId: number }[] }>('/api/keys/custom', { method: 'POST', body: JSON.stringify({
        baseUrl: ANTHROPIC_BASE, apiKey: key.trim(), label: 'Claude (API)', groupLabel: 'Claude',
        models: ids.map(id => ({ model: id, displayName: `Claude ${id}`, supportsTools: true, supportsVision: true })),
      }) })
      const nuevos = (reg.models ?? []).map(m => m.modelDbId)
      for (const id of nuevos) {
        await apiFetch(`/api/models/${id}`, { method: 'PATCH', body: JSON.stringify({ sizeLabel: 'Frontier' }) }).catch(() => undefined)
      }
      // 2) Cadena "claude-primero": copia de la cadena activa, en orden manual, con Claude arriba.
      let perfilId = cadena?.id
      if (!perfilId) {
        const activo = await apiFetch<{ activeProfileId?: number | null }>('/api/profiles/active').catch(() => ({ activeProfileId: null }))
        const creado = await apiFetch<{ id: number }>('/api/profiles', { method: 'POST', body: JSON.stringify({
          name: CADENA, ...(activo?.activeProfileId ? { sourceProfileId: activo.activeProfileId } : {}) }) })
        perfilId = creado.id
      }
      await apiFetch(`/api/profiles/${perfilId}`, { method: 'PUT', body: JSON.stringify({ routing_strategy: 'priority' }) })
      const filas = await apiFetch<FilaPerfil[]>(`/api/profiles/${perfilId}/models`)
      const resto = filas.filter(f => !nuevos.includes(f.model_db_id))
      const orden = [...nuevos.map(id => ({ modelDbId: id, enabled: true })), ...resto.map(f => ({ modelDbId: f.model_db_id, enabled: f.enabled }))]
      await apiFetch(`/api/profiles/${perfilId}/reorder`, { method: 'PUT', body: JSON.stringify(orden.map((o, i) => ({ ...o, priority: i + 1 }))) })
      return nuevos.length
    },
    onSuccess: n => {
      void queryClient.invalidateQueries({ queryKey: ['profiles'] })
      void queryClient.invalidateQueries({ queryKey: ['keys'] })
      setKey('')
      toast.success(`Listo: ${n} modelo(s) de Claude primero en la cadena “${CADENA}”`)
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  return (
    <section className="rounded-3xl border bg-card p-6">
      <div className="flex items-center gap-2">
        <Zap className="size-5" />
        <h2 className="text-lg font-semibold">Automático con API key de Claude</h2>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">API key de Anthropic</span>
        {cadena && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"><span className="size-2 rounded-full bg-emerald-500" /> Activo</span>}
      </div>
      <p className="mt-1 max-w-[65ch] text-sm text-muted-foreground">
        Si pagas Claude por API (<code className="font-mono">sk-ant-…</code>), Claude va <b className="text-foreground">primero</b> y los modelos gratis
        quedan <b className="text-foreground">de respaldo</b>. Mientras haya saldo responde Claude; cuando se acaba, el router salta solo al siguiente
        en la misma petición, sin perder la conversación. No sirve con la suscripción Pro/Max (esa no se puede pasar por el router).
      </p>

      <ol className="mt-4 space-y-3 text-sm">
        <li>
          <div className="font-medium">1. Pega tu API key de Anthropic y los modelos de Claude que usas</div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <input type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} placeholder="sk-ant-…"
              aria-label="API key de Anthropic" className="rounded-lg border bg-background px-3 py-1.5 font-mono text-xs" />
            <input value={modelos} onChange={e => setModelos(e.target.value)} placeholder="Modelos, separados por coma (como en tu consola de Anthropic)"
              aria-label="Modelos de Claude" className="rounded-lg border bg-background px-3 py-1.5 font-mono text-xs" />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={key.trim().length < 20 || !modelos.trim() || activar.isPending} onClick={() => activar.mutate()}>
              {activar.isPending && <Loader2 className="size-3.5 animate-spin" />} Activar Claude primero
            </Button>
            <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener noreferrer" className="text-xs underline underline-offset-2">Sacar API key de Anthropic</a>
          </div>
        </li>
        <li>
          <div className="font-medium">2. Abre Claude Code siempre con este comando</div>
          <p className="mt-1 text-muted-foreground">
            <code className="font-mono">claude-labcron</code> detecta la cadena <code className="font-mono">{CADENA}</code> y la usa: Claude primero, gratis después.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <CopiarBoton texto="claude-labcron" etiqueta="claude-labcron" />
            <CopiarBoton texto="claude-labcron --continue" etiqueta="claude-labcron --continue" />
          </div>
        </li>
      </ol>
    </section>
  )
}

export default function OrquestadorPage() {
  return (
    <div>
      <PageHeader
        title="Orquestador"
        description="Sigue trabajando aunque se acaben los tokens de Claude: misma conversación, modelos gratis del router."
        divider={false}
      />
      <div className="space-y-6">
        <ContinuarConversacion />
        <ModoAutomatico />
        <p className="text-xs text-muted-foreground">
          Los modelos gratis piensan peor que Claude: sirven para terminar lo que estabas haciendo, no para empezar algo complejo.
          Para mejores resultados, deja la estrategia en Equilibrado o Fiable en Modelos.
        </p>
      </div>
    </div>
  )
}
