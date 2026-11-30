import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Loader2, Play, RefreshCw, TerminalSquare, Zap } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { copyText } from '@/lib/clipboard'
import { toast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/page-header'

type Proveedor = 'claude' | 'codex'
type Comandos = { bash?: string; powershell?: string; orquestador: string }
type Sesion = { sessionId: string; cwd: string; updatedAt: string; title: string; mensajes: number; comandos: Comandos }
type SesionProveedor = Sesion & { proveedor: Proveedor }
type RespuestaSesiones = { sessions?: Sesion[]; puedeAbrir?: boolean; perfilLabcron?: boolean }
type Perfil = { id: number; name: string; is_active?: boolean | number }
type FilaPerfil = { model_db_id: number; priority: number; enabled: boolean; platform: string; model_id: string }

const COMANDO_CODEX = 'codex --profile labcron -m auto:codex-primero --sandbox workspace-write --ask-for-approval on-request'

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

function TarjetaClaude() {
  return (
    <section className="rounded-3xl border bg-card p-6">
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
      <ModoAutomatico proveedor="claude" />
    </section>
  )
}

function TarjetaCodex() {
  const { data } = useQuery<RespuestaSesiones>({
    queryKey: ['labcron', 'codex-sessions'],
    queryFn: () => apiFetch('/api/labcron/codex-sessions'),
  })
  return (
    <section className="rounded-3xl border bg-card p-6">
      <div className="flex items-center gap-2">
        <TerminalSquare className="size-5" />
        <h2 className="text-lg font-semibold">Llegué al límite de Codex</h2>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">ChatGPT Plus / Pro</span>
      </div>
      <p className="mt-1 max-w-[65ch] text-sm text-muted-foreground">
        Elige abajo la conversación de Codex y pulsa <b className="text-foreground">Seguir con Labcron</b>. Se abre en una terminal
        nueva la <b className="text-foreground">misma conversación, con todo su historial</b>, usando los modelos gratis del router.
        Cuando Codex se renueve, vuelve a abrirla con <code className="font-mono">codex resume</code>.
      </p>
      {data?.perfilLabcron === false && (
        <div className="mt-3 rounded-xl bg-amber-600/15 p-3 text-xs text-amber-700 dark:bg-amber-400/15 dark:text-amber-400">
          Falta el perfil <code className="font-mono">labcron</code> de Codex. Instálalo con{' '}
          <code className="font-mono">bash ~/.codex/skills/orquestar-codex/instalar.sh</code>.
        </div>
      )}
      <ModoAutomatico proveedor="codex" />
    </section>
  )
}

function ModoAutomatico({ proveedor }: { proveedor: Proveedor }) {
  const esCodex = proveedor === 'codex'
  const CADENA = esCodex ? 'codex-primero' : 'claude-primero'
  const etiqueta = esCodex ? 'OpenAI' : 'Claude'
  const baseUrl = esCodex ? 'https://api.openai.com/v1' : 'https://api.anthropic.com/v1'
  const placeholderKey = esCodex ? 'sk-…' : 'sk-ant-…'
  const placeholderModelos = esCodex
    ? 'Modelos, separados por coma (como en tu consola de OpenAI)'
    : 'Modelos, separados por coma (como en tu consola de Anthropic)'
  const enlace = esCodex ? 'https://platform.openai.com/api-keys' : 'https://console.anthropic.com/settings/keys'

  const queryClient = useQueryClient()
  const [key, setKey] = useState('')
  const [modelos, setModelos] = useState('')
  const { data: perfiles } = useQuery<Perfil[]>({ queryKey: ['profiles'], queryFn: () => apiFetch('/api/profiles') })
  const cadena = (Array.isArray(perfiles) ? perfiles : []).find(p => p.name === CADENA)

  const activar = useMutation({
    mutationFn: async () => {
      const ids = modelos.split(/[\s,]+/).map(m => m.trim()).filter(Boolean)
      if (!ids.length) throw new Error(esCodex
        ? 'Escribe al menos un modelo de OpenAI (por ejemplo el que usas en tu cuenta).'
        : 'Escribe al menos un modelo de Claude (por ejemplo el que usas en tu cuenta).')
      const reg = await apiFetch<{ models?: { modelDbId: number }[] }>('/api/keys/custom', { method: 'POST', body: JSON.stringify({
        baseUrl, apiKey: key.trim(), label: `${etiqueta} (API)`, groupLabel: etiqueta,
        models: ids.map(id => ({ model: id, displayName: `${etiqueta} ${id}`, supportsTools: true, supportsVision: true })),
      }) })
      const nuevos = (reg.models ?? []).map(m => m.modelDbId)
      for (const id of nuevos) {
        await apiFetch(`/api/models/${id}`, { method: 'PATCH', body: JSON.stringify({ sizeLabel: 'Frontier' }) }).catch(() => undefined)
      }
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
      toast.success(`Listo: ${n} modelo(s) de ${etiqueta} primero en la cadena “${CADENA}”`)
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  return (
    <div className="mt-6 border-t pt-6">
      <div className="flex items-center gap-2">
        <Zap className="size-5" />
        <h2 className="text-base font-semibold">Automático con API key de {etiqueta}</h2>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">API key de {esCodex ? 'OpenAI' : 'Anthropic'}</span>
        {cadena && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"><span className="size-2 rounded-full bg-emerald-500" /> Activo</span>}
      </div>
      {esCodex ? (
        <p className="mt-1 max-w-[65ch] text-sm text-muted-foreground">
          Si pagas OpenAI por API (<code className="font-mono">sk-…</code>), sus modelos van{' '}
          <b className="text-foreground">primero</b> y los gratis quedan <b className="text-foreground">de respaldo</b>. Mientras haya
          saldo responden sus modelos; cuando se acaba, el router salta solo al siguiente en la misma petición, sin perder la
          conversación. No sirve con la suscripción ChatGPT Plus/Pro (esa no se puede pasar por el router).
        </p>
      ) : (
        <p className="mt-1 max-w-[65ch] text-sm text-muted-foreground">
          Si pagas Claude por API (<code className="font-mono">sk-ant-…</code>), Claude va <b className="text-foreground">primero</b> y los modelos gratis
          quedan <b className="text-foreground">de respaldo</b>. Mientras haya saldo responde Claude; cuando se acaba, el router salta solo al siguiente
          en la misma petición, sin perder la conversación. No sirve con la suscripción Pro/Max (esa no se puede pasar por el router).
        </p>
      )}

      <ol className="mt-4 space-y-3 text-sm">
        <li>
          <div className="font-medium">1. Pega tu API key de {etiqueta} y los modelos de {etiqueta} que usas</div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <input type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} placeholder={placeholderKey}
              aria-label={`API key de ${esCodex ? 'OpenAI' : 'Anthropic'}`} className="rounded-lg border bg-background px-3 py-1.5 font-mono text-xs" />
            <input value={modelos} onChange={e => setModelos(e.target.value)} placeholder={placeholderModelos}
              aria-label={`Modelos de ${etiqueta}`} className="rounded-lg border bg-background px-3 py-1.5 font-mono text-xs" />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={key.trim().length < 20 || !modelos.trim() || activar.isPending} onClick={() => activar.mutate()}>
              {activar.isPending && <Loader2 className="size-3.5 animate-spin" />} Activar {etiqueta} primero
            </Button>
            <a href={enlace} target="_blank" rel="noopener noreferrer" className="text-xs underline underline-offset-2">Sacar API key de {esCodex ? 'OpenAI' : 'Anthropic'}</a>
          </div>
        </li>
        <li>
          <div className="font-medium">2. Abre {esCodex ? 'Codex' : 'Claude Code'} siempre con este comando</div>
          {esCodex ? (
            <>
              <p className="mt-1 text-muted-foreground">
                Usa la cadena <code className="font-mono">{CADENA}</code> para poner OpenAI primero y los gratis de respaldo.
              </p>
              <div className="mt-2 break-all rounded-lg border bg-background px-3 py-1.5 font-mono text-xs"><code>{COMANDO_CODEX}</code></div>
              <div className="mt-2 flex flex-wrap gap-2">
                <CopiarBoton texto={COMANDO_CODEX} etiqueta="Comando" />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Necesita <code className="font-mono">LABCRON_KEY</code> en tu entorno:{' '}
                <code className="font-mono">setx LABCRON_KEY &lt;clave unificada&gt;</code>
              </p>
            </>
          ) : (
            <>
              <p className="mt-1 text-muted-foreground">
                <code className="font-mono">claude-labcron</code> detecta la cadena <code className="font-mono">{CADENA}</code> y la usa: Claude primero, gratis después.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <CopiarBoton texto="claude-labcron" etiqueta="claude-labcron" />
                <CopiarBoton texto="claude-labcron --continue" etiqueta="claude-labcron --continue" />
              </div>
            </>
          )}
        </li>
      </ol>
    </div>
  )
}

function ListaConversaciones() {
  const [filtro, setFiltro] = useState<'todas' | 'claude' | 'codex'>('todas')
  const claude = useQuery<RespuestaSesiones>({
    queryKey: ['labcron', 'claude-sessions'],
    queryFn: () => apiFetch('/api/labcron/claude-sessions'),
  })
  const codex = useQuery<RespuestaSesiones>({
    queryKey: ['labcron', 'codex-sessions'],
    queryFn: () => apiFetch('/api/labcron/codex-sessions'),
  })
  const { data: perfiles } = useQuery<Perfil[]>({ queryKey: ['profiles'], queryFn: () => apiFetch('/api/profiles') })
  const hayCadenaCodex = (Array.isArray(perfiles) ? perfiles : []).some(p => p.name === 'codex-primero')

  const abrir = useMutation({
    mutationFn: (s: SesionProveedor) => apiFetch<{ cwd: string }>(
      s.proveedor === 'codex' ? '/api/labcron/codex-continue' : '/api/labcron/claude-continue',
      { method: 'POST', body: JSON.stringify(s.proveedor === 'codex' && hayCadenaCodex
        ? { sessionId: s.sessionId, cadena: true }
        : { sessionId: s.sessionId }) },
    ),
    onSuccess: r => toast.success(`Se abrió una terminal en ${r.cwd} con la conversación y los modelos de Labcron`),
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const sesiones: SesionProveedor[] = [
    ...(claude.data?.sessions ?? []).map(s => ({ ...s, proveedor: 'claude' as const })),
    ...(codex.data?.sessions ?? []).map(s => ({ ...s, proveedor: 'codex' as const })),
  ].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
  const conteos = {
    todas: sesiones.length,
    claude: sesiones.filter(s => s.proveedor === 'claude').length,
    codex: sesiones.filter(s => s.proveedor === 'codex').length,
  }
  const visibles = filtro === 'todas' ? sesiones : sesiones.filter(s => s.proveedor === filtro)
  const cargando = claude.isLoading || codex.isLoading
  const actualizando = claude.isFetching || codex.isFetching

  return (
    <section className="rounded-3xl border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Tus conversaciones</h2>
          <p className="mt-1 text-sm text-muted-foreground">Retoma la conversación que estabas usando con los modelos gratis del router.</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => { void claude.refetch(); void codex.refetch() }} disabled={actualizando}>
          <RefreshCw className={`size-3.5 ${actualizando ? 'animate-spin' : ''}`} /> Actualizar
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          key="todas"
          variant={filtro === 'todas' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setFiltro('todas')}
        >
          {`Todas (${conteos.todas})`}
        </Button>
        <Button
          key="claude"
          variant={filtro === 'claude' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setFiltro('claude')}
        >
          {`Claude (${conteos.claude})`}
        </Button>
        <Button
          key="codex"
          variant={filtro === 'codex' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setFiltro('codex')}
        >
          {`Codex (${conteos.codex})`}
        </Button>
      </div>

      <div className="mt-4 space-y-2">
        {cargando && <div className="text-sm text-muted-foreground"><Loader2 className="mr-1 inline size-4 animate-spin" /> Buscando tus conversaciones…</div>}
        {!cargando && !sesiones.length && (
          <div className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
            No encontré conversaciones de Claude Code ni de Codex en esta computadora.
          </div>
        )}
        {visibles.map(s => (
          <div key={`${s.proveedor}-${s.sessionId}`} className="rounded-xl border p-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">{s.proveedor === 'claude' ? 'Claude' : 'Codex'}</span>
                  <div className="line-clamp-2 text-sm font-medium" title={s.title}>{s.title}</div>
                </div>
                <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground" title={s.cwd}>
                  {s.cwd} · {s.mensajes} mensaje{s.mensajes === 1 ? '' : 's'} · {hace(s.updatedAt)}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(s.proveedor === 'claude' ? claude.data?.puedeAbrir : codex.data?.puedeAbrir) && (
                  <Button size="sm" disabled={abrir.isPending} onClick={() => abrir.mutate(s)}>
                    {abrir.isPending && abrir.variables?.sessionId === s.sessionId && abrir.variables?.proveedor === s.proveedor
                      ? <Loader2 className="size-3.5 animate-spin" />
                      : <Play className="size-3.5" />}
                    Seguir con Labcron
                  </Button>
                )}
                <CopiarBoton texto={s.comandos.orquestador} etiqueta="Comando" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

export default function OrquestadorPage() {
  return (
    <div>
      <PageHeader
        title="Orquestador"
        description="Sigue trabajando aunque se acaben los tokens de Claude o de Codex: misma conversación, modelos gratis del router."
        divider={false}
      />
      <div className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-2">
          <TarjetaClaude />
          <TarjetaCodex />
        </div>
        <ListaConversaciones />
        <p className="text-xs text-muted-foreground">
          Los modelos gratis piensan peor que Claude: sirven para terminar lo que estabas haciendo, no para empezar algo complejo.
          Para mejores resultados, deja la estrategia en Equilibrado o Fiable en Modelos.
        </p>
      </div>
    </div>
  )
}
