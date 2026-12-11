import { useState } from 'react'
import { useIsFetching, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, RefreshCw, TerminalSquare } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { useI18n } from '@/i18n'
import { toast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { PageHeader } from '@/components/page-header'
import { PrioridadAgentes } from '@/components/orquestador/prioridad-agentes'
import { type Perfil, type RespuestaSesiones } from '@/components/orquestador/lista-conversaciones'
import { PERFIL_ORQUESTADOR } from '@/components/orquestador/perfil-orquestador'

type Proveedor = 'claude' | 'codex'
type Ventana = { usado: number; renueva?: string }
type Medidor = {
  disponible: boolean; motivo?: 'claudeMissing' | 'claudeStale' | 'codexMissing'; actualizado?: string
  cincoHoras?: Ventana; semanal?: Ventana; bloqueo?: { tipo: string; desde: string }
  statusLine?: 'conectada' | 'ninguna' | 'otra'; comandoStatusLine?: string
}
type Limites = Record<Proveedor, Medidor>
type PerfilOrquestador = { perfilId: number | null }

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
    hour: 'numeric', minute: '2-digit', hour12: true,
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
    weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true,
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
        <div className="grid gap-6 lg:grid-cols-2">
          <TarjetaClaude />
          <TarjetaCodex />
        </div>
        <p className="text-xs text-muted-foreground">
          Los modelos gratis piensan peor que Claude: sirven para terminar lo que estabas haciendo, no para empezar algo complejo.
          Para mejores resultados, deja la estrategia en Equilibrado o Fiable en Modelos.
        </p>
      </div>
    </div>
  )
}
