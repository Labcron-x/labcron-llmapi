import { useIsFetching, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, RefreshCw } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { useI18n } from '@/i18n'
import { toast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/page-header'
import { PrioridadAgentes } from '@/components/orquestador/prioridad-agentes'
import { AgentesSinCuota, RevisionSistema } from '@/components/orquestador/salud-orquestador'
import { AvisosConfig } from '@/components/avisos/avisos-config'

type Proveedor = 'claude' | 'codex'
type Ventana = { usado: number; renueva?: string }
type Medidor = {
  disponible: boolean; motivo?: 'claudeMissing' | 'claudeStale' | 'codexMissing'; actualizado?: string; viejo?: boolean
  cincoHoras?: Ventana; semanal?: Ventana; bloqueo?: { tipo: string; desde: string }
  statusLine?: 'conectada' | 'ninguna' | 'otra'; comandoStatusLine?: string
}
type Limites = Record<Proveedor, Medidor>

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
                {medidor.disponible && medidor.viejo && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">{t('orquestador.claudeStale')}</p>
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
        <AgentesSinCuota />
        <RevisionSistema />
        <AvisosConfig />
      </div>
    </div>
  )
}
