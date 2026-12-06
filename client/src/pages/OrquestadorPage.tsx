import { useState } from 'react'
import { useIsFetching, useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Loader2, Play, RefreshCw, TerminalSquare, Zap } from 'lucide-react'
import { API_BASE, apiFetch, getToken } from '@/lib/api'
import { useI18n } from '@/i18n'
import { copyText } from '@/lib/clipboard'
import { toast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { PageHeader } from '@/components/page-header'
import { PrioridadAgentes } from '@/components/orquestador/prioridad-agentes'

type Proveedor = 'claude' | 'codex'
type Comandos = { bash?: string; powershell?: string; orquestador: string }
type Sesion = { sessionId: string; cwd: string; updatedAt: string; title: string; mensajes: number; comandos: Comandos }
type SesionProveedor = Sesion & { proveedor: Proveedor }
type RespuestaSesiones = { sessions?: Sesion[]; puedeAbrir?: boolean; perfilLabcron?: boolean }
type Perfil = { id: number; name: string; is_active?: boolean | number }
type FilaPerfil = { model_db_id: number; priority: number; enabled: boolean; platform: string; model_id: string }
type Ventana = { usado: number; renueva?: string }
type Medidor = {
  disponible: boolean; motivo?: 'claudeMissing' | 'claudeStale' | 'codexMissing'; actualizado?: string
  cincoHoras?: Ventana; semanal?: Ventana; bloqueo?: { tipo: string; desde: string }
  statusLine?: 'conectada' | 'ninguna' | 'otra'; comandoStatusLine?: string
}
type Limites = Record<Proveedor, Medidor>
type Proyectos = { carpetas: string[]; puedeAbrir: boolean }
type Modo = Proveedor | 'labcron' | 'codex-api'
type PerfilOrquestador = { perfilId: number | null }

const COMANDO_CODEX = 'codex --profile labcron -m auto:codex-primero --sandbox workspace-write --ask-for-approval on-request'
const PERFIL_ORQUESTADOR = ['labcron', 'orquestador-perfil']
const rutaPerfil = (proveedor: Proveedor) => `/api/labcron/orquestador-perfil/${proveedor}`

function usePerfilOrquestador(proveedor: Proveedor) {
  return useQuery<PerfilOrquestador>({
    queryKey: [...PERFIL_ORQUESTADOR, proveedor],
    queryFn: () => apiFetch(rutaPerfil(proveedor)),
  })
}

function VentanaLimite({ titulo, ventana, semanal }: { titulo: string; ventana?: Ventana; semanal?: boolean }) {
  const { t, locale } = useI18n()
  const usado = ventana?.usado
  const porcentaje = usado === undefined ? undefined : new Intl.NumberFormat(locale, {
    style: 'percent', maximumFractionDigits: 2,
  }).format(usado / 100)
  const color = usado === undefined ? '' : usado >= 90 ? 'bg-red-500' : usado >= 70 ? 'bg-amber-500' : 'bg-emerald-500'
  const renueva = ventana?.renueva && new Intl.DateTimeFormat(locale, {
    ...(semanal && { weekday: 'long', month: 'short', day: 'numeric' }),
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(ventana.renueva))

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span>{titulo}</span>
        <span className="text-muted-foreground tabular-nums">
          {porcentaje === undefined ? t('orquestador.noData') : t('orquestador.used', { porcentaje })}
        </span>
      </div>
      {usado !== undefined && (
        <>
          <div role="meter" aria-label={titulo} aria-valuemin={0} aria-valuemax={100} aria-valuenow={usado}
            aria-valuetext={t('orquestador.used', { porcentaje: porcentaje ?? '' })} className="h-2 overflow-hidden rounded-full bg-muted">
            <div className={`h-full rounded-full ${color}`} style={{ width: `${usado}%` }} />
          </div>
          <p className="text-xs text-muted-foreground">
            {renueva ? t(semanal ? 'orquestador.resetsOn' : 'orquestador.resetsAt', { renueva }) : t('orquestador.resetUnknown')}
          </p>
        </>
      )}
    </div>
  )
}

function MedidoresLimites() {
  const { t, locale } = useI18n()
  const hora = (iso: string) => new Intl.DateTimeFormat(locale, {
    weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(iso))
  const queryClient = useQueryClient()
  const limites = useQuery<Limites>({
    queryKey: ['labcron', 'limites'],
    queryFn: () => apiFetch('/api/labcron/limites'),
    refetchInterval: 30_000,
  })
  const conectarClaude = useMutation({
    mutationFn: () => apiFetch<{ ok: true; statusLine: string }>('/api/labcron/limites/conectar-claude', { method: 'POST' }),
    onSuccess: () => {
      toast.success(t('orquestador.connectedOk'))
      void queryClient.invalidateQueries({ queryKey: ['labcron', 'limites'] })
    },
    onError: (e: Error) => {
      toast.error(e.message || t('orquestador.connectError'))
      void queryClient.invalidateQueries({ queryKey: ['labcron', 'limites'] })
    },
  })
  const actualizando = useIsFetching({ queryKey: ['labcron'] }) > 0
  const medidores = limites.data
  const claude = medidores?.claude
  const aviso = (claude?.cincoHoras?.usado ?? 0) >= 85 || (claude?.semanal?.usado ?? 0) >= 85

  return (
    <section aria-labelledby="orquestador-limites" className="space-y-4 rounded-3xl border bg-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="orquestador-limites" className="text-lg font-semibold">{t('orquestador.limits')}</h2>
        <Button size="sm" variant="outline" disabled={actualizando}
          onClick={() => void queryClient.refetchQueries({ queryKey: ['labcron'] })}>
          <RefreshCw className={`size-3.5 ${actualizando ? 'animate-spin' : ''}`} /> {t('orquestador.refresh')}
        </Button>
      </div>
      {limites.isPending && <p role="status" className="text-sm text-muted-foreground">{t('common.loading')}</p>}
      {limites.isError && <p role="status" className="text-sm text-muted-foreground">{t('orquestador.limitsError')}</p>}
      {medidores && (
        <div className="grid gap-3 md:grid-cols-2">
          {(['claude', 'codex'] as const).map(proveedor => {
            const medidor = medidores[proveedor]
            const isClaude = proveedor === 'claude'
            const statusLine = medidor.statusLine
            return (
              <div key={proveedor} className="space-y-3 rounded-xl border p-4">
                <h3 className="font-semibold">{proveedor === 'claude' ? 'Claude' : 'Codex'}</h3>
                {medidor.bloqueo && (
                  <p role="alert" className="rounded-lg bg-red-500/15 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300">
                    {medidor.bloqueo.tipo === 'workspace_member_credits_depleted'
                      ? t('orquestador.codexCreditsDepleted')
                      : t('orquestador.codexLimitReached', { tipo: medidor.bloqueo.tipo })}
                  </p>
                )}
                <VentanaLimite titulo={t('orquestador.fiveHours')} ventana={medidor.cincoHoras} />
                <VentanaLimite titulo={t('orquestador.weekly')} ventana={medidor.semanal} semanal />
                {isClaude && !medidor.disponible && (statusLine === 'ninguna' || !statusLine) && (
                  <div className="space-y-2">
                    <p className="text-xs text-muted-foreground">{t('orquestador.claudeMissing')}</p>
                    <Button size="sm" variant="outline" disabled={conectarClaude.isPending} onClick={() => conectarClaude.mutate()}>
                      {conectarClaude.isPending && <Loader2 className="size-3.5 animate-spin" />}
                      {t('orquestador.connectClaude')}
                    </Button>
                  </div>
                )}
                {isClaude && !medidor.disponible && statusLine === 'conectada' && (
                  <p className="text-xs text-muted-foreground">
                    {t(medidor.motivo === 'claudeStale' ? 'orquestador.claudeStale' : 'orquestador.claudeConnectedNoData')}
                  </p>
                )}
                {isClaude && !medidor.disponible && statusLine === 'otra' && (
                  <div className="space-y-2">
                    <p className="text-xs text-muted-foreground">{t('orquestador.claudeHasOtherStatusLine')}</p>
                    {medidor.comandoStatusLine && (
                      <code className="block rounded bg-muted px-2 py-1 text-[11px] break-all select-all">{medidor.comandoStatusLine}</code>
                    )}
                  </div>
                )}
                {!isClaude && !medidor.disponible && medidor.motivo && (
                  <p className="text-xs text-muted-foreground">{t(`orquestador.${medidor.motivo}`)}</p>
                )}
                {medidor.disponible && (!medidor.cincoHoras || !medidor.semanal) && (
                  <p className="text-xs text-muted-foreground">{t('orquestador.missingWindow')}</p>
                )}
                {medidor.disponible && medidor.actualizado && (
                  <p className="text-xs text-muted-foreground">{t('orquestador.readAt', { hora: hora(medidor.actualizado) })}</p>
                )}
              </div>
            )
          })}
        </div>
      )}
      {aviso && (
        <p role="status" className="rounded-xl bg-amber-500/15 px-3 py-2 text-sm font-medium text-amber-800 dark:text-amber-300">
          {t('orquestador.claudeWarning')}
        </p>
      )}
    </section>
  )
}

function IniciarOrquestador() {
  const { t } = useI18n()
  const guardandoPerfil = useIsMutating({ mutationKey: PERFIL_ORQUESTADOR }) > 0
  const [seleccion, setSeleccion] = useState('')
  const [continuar, setContinuar] = useState(false)
  const proyectos = useQuery({
    queryKey: ['labcron', 'proyectos'],
    queryFn: async () => {
      const token = getToken()
      const res = await fetch(`${API_BASE}/api/labcron/proyectos`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data: Proyectos = await res.json()
      return { ...data, codexApi: res.headers.get('X-Orquestador-Codex-Api') === 'true' }
    },
  })
  const carpetas = proyectos.data?.carpetas
  const faltaKey = proyectos.data?.puedeAbrir && !proyectos.data.codexApi
  const cwd = carpetas?.includes(seleccion) ? seleccion : ''
  const abrir = useMutation({
    mutationFn: (modo: Modo) => apiFetch<{ ok: true }>('/api/labcron/iniciar-orquestador', {
      method: 'POST', body: JSON.stringify({ modo, cwd, continuar }),
    }),
    onSuccess: () => toast.success(t('orquestador.opened')),
    onError: () => {
      toast.error(t('orquestador.openError'))
      void proyectos.refetch()
    },
  })
  const modos = [
    ['claude', 'Claude'],
    ['labcron', t('orquestador.labcron')],
    ['codex', t('orquestador.codexChatgpt')],
    ['codex-api', t('orquestador.codexApi')],
  ] as const

  return (
    <section aria-labelledby="orquestador-terminal" className="space-y-4 rounded-3xl border bg-card p-6">
      <h2 id="orquestador-terminal" className="text-lg font-semibold">{t('orquestador.openTerminal')}</h2>
      <div className="flex flex-wrap items-end gap-4">
        <label className="grid w-full gap-1 text-sm sm:max-w-xl">
          {t('orquestador.projectFolder')}
          <select value={cwd} title={cwd || undefined} onChange={e => setSeleccion(e.target.value)} disabled={!carpetas?.length || abrir.isPending}
            className="w-full rounded-lg border bg-background px-3 py-2 text-sm">
            <option value="" disabled>{t('orquestador.chooseFolder')}</option>
            {carpetas?.map(carpeta => {
              const nombre = carpeta.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1)
              return <option key={carpeta} value={carpeta}>{nombre ? `${nombre} — ${carpeta}` : carpeta}</option>
            })}
          </select>
        </label>
        <label className="flex items-center gap-2 py-2 text-sm">
          <input type="checkbox" checked={continuar} onChange={e => setContinuar(e.target.checked)} disabled={abrir.isPending} />
          {t('orquestador.resumeLast')}
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        {modos.map(([modo, etiqueta]) => (
          <Button key={modo} size="sm" variant="outline"
            disabled={!cwd || !proyectos.data?.puedeAbrir || abrir.isPending || guardandoPerfil || (modo === 'codex-api' && !proyectos.data.codexApi)}
            aria-describedby={modo === 'codex-api' && faltaKey ? 'orquestador-codex-key' : undefined}
            onClick={() => abrir.mutate(modo)}>
            {abrir.isPending && abrir.variables === modo && <Loader2 className="size-3.5 animate-spin" />}
            {etiqueta}
          </Button>
        ))}
      </div>
      {proyectos.isPending && <p role="status" className="text-sm text-muted-foreground">{t('common.loading')}</p>}
      {proyectos.isError && <p role="status" className="text-sm text-muted-foreground">{t('orquestador.projectsError')}</p>}
      {proyectos.data?.puedeAbrir === false && <p className="text-sm text-muted-foreground">{t('orquestador.localOnly')}</p>}
      {carpetas?.length === 0 && <p className="text-sm text-muted-foreground">{t('orquestador.noProjects')}</p>}
      {faltaKey && (
        <p id="orquestador-codex-key" className="text-sm text-muted-foreground">{t('orquestador.apiKeyMissing')}</p>
      )}
    </section>
  )
}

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

function SelectorPerfilOrquestador({ proveedor }: { proveedor: Proveedor }) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const queryKey = [...PERFIL_ORQUESTADOR, proveedor]
  const configuracion = usePerfilOrquestador(proveedor)
  const perfiles = useQuery<Perfil[]>({ queryKey: ['profiles'], queryFn: () => apiFetch('/api/profiles') })
  const [borrador, setBorrador] = useState<number | null>(null)
  const opciones = Array.isArray(perfiles.data) ? perfiles.data : []
  const perfilId = configuracion.data?.perfilId ?? null
  const activo = perfilId !== null
  const seleccionado = opciones.find(p => p.id === (perfilId ?? borrador))
  const borrado = activo && perfiles.isSuccess && !seleccionado
  const guardar = useMutation({
    mutationKey: queryKey,
    onMutate: () => queryClient.cancelQueries({ queryKey }),
    mutationFn: (perfilId: number | null) => apiFetch<PerfilOrquestador>(rutaPerfil(proveedor), {
      method: 'PUT', body: JSON.stringify({ perfilId }),
    }),
    onSuccess: data => queryClient.setQueryData(queryKey, data),
    onError: () => {
      toast.error(t('orquestador.profileError'))
      void perfiles.refetch()
    },
  })
  const id = `orquestador-perfil-${proveedor}`

  return (
    <div className="mt-4 space-y-2 rounded-xl border p-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span id={id}>{t('orquestador.useModelProfile')}</span>
        <Switch aria-labelledby={id} checked={activo}
          disabled={configuracion.isPending || configuracion.isError || guardar.isPending || (!activo && !seleccionado)}
          onCheckedChange={checked => {
            if (checked && seleccionado) guardar.mutate(seleccionado.id)
            if (!checked) {
              setBorrador(perfilId)
              guardar.mutate(null)
            }
          }} />
      </div>
      <select aria-label={t('orquestador.chooseModelProfile')} aria-describedby={`${id}-estado`}
        value={seleccionado?.id ?? ''} disabled={!opciones.length || guardar.isPending || !configuracion.isSuccess || perfiles.isError}
        onChange={e => {
          const elegido = Number(e.target.value)
          setBorrador(elegido)
          if (activo) guardar.mutate(elegido)
        }} className="w-full rounded-lg border bg-background px-3 py-2">
        <option value="" disabled>{t('orquestador.chooseModelProfile')}</option>
        {opciones.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <p id={`${id}-estado`} role="status" className={borrado ? 'text-amber-800 dark:text-amber-300' : 'text-muted-foreground'}>
        {configuracion.isError || perfiles.isError ? t('orquestador.profileError')
          : configuracion.isPending || perfiles.isPending || guardar.isPending ? t('common.loading')
          : borrado ? t('orquestador.profileMissing')
          : activo && seleccionado ? t('orquestador.profileEnabled', { perfil: seleccionado.name })
          : t('orquestador.profileDisabled')}
      </p>
    </div>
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
      <SelectorPerfilOrquestador proveedor="claude" />
      <ModoAutomatico proveedor="claude" />
    </section>
  )
}

function TarjetaCodex() {
  const perfil = usePerfilOrquestador('codex')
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
      {data?.perfilLabcron === false && perfil.data?.perfilId === null && (
        <div className="mt-3 rounded-xl bg-amber-600/15 p-3 text-xs text-amber-700 dark:bg-amber-400/15 dark:text-amber-400">
          Falta el perfil <code className="font-mono">labcron</code> de Codex. Instálalo con{' '}
          <code className="font-mono">bash ~/.codex/skills/orquestar-codex/instalar.sh</code>.
        </div>
      )}
      <SelectorPerfilOrquestador proveedor="codex" />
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
  const guardandoPerfil = useIsMutating({ mutationKey: PERFIL_ORQUESTADOR }) > 0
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

  return (
    <section className="rounded-3xl border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Tus conversaciones</h2>
          <p className="mt-1 text-sm text-muted-foreground">Retoma la conversación que estabas usando con los modelos gratis del router.</p>
        </div>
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
                  <Button size="sm" disabled={abrir.isPending || guardandoPerfil} onClick={() => abrir.mutate(s)}>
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
        <MedidoresLimites />
        <PrioridadAgentes />
        <IniciarOrquestador />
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
