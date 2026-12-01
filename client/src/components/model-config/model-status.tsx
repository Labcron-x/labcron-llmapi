import { useQuery } from '@tanstack/react-query'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import type { Chain } from '@/components/chain-manager'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { providerLabel, type RoutingData } from '@/lib/routing'

const refetchInterval = 10_000

interface LastResponse {
  platform: string
  modelId: string
  createdAt: string
  keyLabel: string | null
}

export function ModelStatus() {
  const { t, locale } = useI18n()
  const profiles = useQuery({
    queryKey: ['profiles'],
    queryFn: () => apiFetch<Chain[]>('/api/profiles'),
    refetchInterval,
  })
  const active = useQuery({
    queryKey: ['profiles', 'active'],
    queryFn: () => apiFetch<{ activeProfileId: number | null }>('/api/profiles/active'),
    refetchInterval,
  })
  const profile = profiles.data?.find(item => item.id === active.data?.activeProfileId)
  const routing = useQuery({
    queryKey: ['fallback', 'routing'],
    queryFn: () => apiFetch<Pick<RoutingData, 'strategy'>>('/api/fallback/routing'),
    enabled: Boolean(profile && !profile.routing_strategy),
    refetchInterval,
  })
  const last = useQuery({
    queryKey: ['model-config', 'last-response'],
    queryFn: () => apiFetch<{ lastResponse: LastResponse | null }>('/api/model-config/last-response'),
    refetchInterval,
  })

  const strategy = profile?.routing_strategy ?? (routing.isError ? undefined : routing.data?.strategy)
  const routerError = active.isError || (active.data?.activeProfileId != null && profiles.isError)
  const routerPending = active.isPending || (active.data?.activeProfileId != null && profiles.isPending)
  const routerKnown = !routerError && !routerPending
  const response = last.data?.lastResponse
  return (
    <Card role="region" aria-label={t('common.status')} className="mb-4">
      <CardHeader>
        <h2 className="text-base font-semibold">{t('common.status')}</h2>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="min-w-0 space-y-1">
            <dt className="font-medium">{t('modelConfig.routerProfile')}</dt>
            <dd className="flex items-baseline gap-2 text-muted-foreground">
              {routerKnown && <StatusDot active={Boolean(profile)} />}
              {routerError ? t('errors.boundaryTitle') : routerPending ? t('common.loading')
                : profile ? t('modelConfig.activeWith', { profile: profile.name }) : t('common.inactive')}
            </dd>
            {routerKnown && profile && (
              <dd className="text-muted-foreground">
                {t('strategies.title')} · {strategy ? t(`strategies.${strategy === 'priority' ? 'manual' : strategy}`)
                  : routing.isError ? t('errors.boundaryTitle') : t('common.loading')}
              </dd>
            )}
          </div>
          <OrchestratorStatus provider="claude" name="Claude" profiles={profiles} />
          <OrchestratorStatus provider="codex" name="Codex" profiles={profiles} />
          <div className="min-w-0 space-y-1">
            <dt className="font-medium">{t('modelConfig.lastResponse')}</dt>
            <dd className="break-words text-muted-foreground">
              {last.isError ? t('errors.boundaryTitle') : last.isPending ? t('common.loading') : response ? (
                <>
                  {providerLabel({ ...response, source: response.platform === 'custom' ? 'custom' : undefined })} ·{' '}
                  <bdi>{response.modelId}</bdi> ·{' '}
                  <time dateTime={response.createdAt}>{relativeTime(response.createdAt, last.dataUpdatedAt, locale)}</time>
                </>
              ) : t('modelConfig.noRequests')}
            </dd>
          </div>
        </dl>
        {routerKnown && profile && strategy && strategy !== 'priority' && (
          <p className="mt-4 rounded-lg bg-amber-500/10 px-3 py-2 text-amber-800 dark:text-amber-300">
            {t('modelConfig.automaticOrder')}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

function OrchestratorStatus({ provider, name, profiles }: {
  provider: 'claude' | 'codex'
  name: string
  profiles: { data: Chain[] | undefined; isPending: boolean; isError: boolean }
}) {
  const { t } = useI18n()
  const configuration = useQuery({
    queryKey: ['labcron', 'orquestador-perfil', provider],
    queryFn: () => apiFetch<{ perfilId: number | null }>(`/api/labcron/orquestador-perfil/${provider}`),
    refetchInterval,
  })
  const profileId = configuration.data?.perfilId
  const profile = profiles.data?.find(item => item.id === profileId)
  const error = configuration.isError || (profileId != null && profiles.isError)
  const pending = configuration.isPending || (profileId != null && profiles.isPending)
  const missing = !error && !pending && profileId != null && !profile
  return (
    <div className="min-w-0 space-y-1">
      <dt className="font-medium">{t('modelConfig.orchestrator', { name })}</dt>
      <dd className={`flex items-baseline gap-2 ${missing ? 'text-amber-800 dark:text-amber-300' : 'text-muted-foreground'}`}>
        {!error && !pending && <StatusDot active={Boolean(profile)} />}
        {error ? t('errors.boundaryTitle') : pending ? t('common.loading')
          : missing ? t('orquestador.profileMissing')
          : profile ? t('modelConfig.activeWith', { profile: profile.name }) : t('orquestador.profileDisabled')}
      </dd>
    </div>
  )
}

function StatusDot({ active }: { active: boolean }) {
  return <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${active ? 'bg-emerald-500' : 'bg-gray-400'}`} />
}

function relativeTime(timestamp: string, now: number, locale: string) {
  const elapsed = Math.max(0, Math.floor((now - Date.parse(timestamp)) / 1_000))
  const format = new Intl.RelativeTimeFormat(locale)
  if (elapsed < 60) return format.format(-elapsed, 'second')
  if (elapsed < 3_600) return format.format(-Math.floor(elapsed / 60), 'minute')
  if (elapsed < 86_400) return format.format(-Math.floor(elapsed / 3_600), 'hour')
  return format.format(-Math.floor(elapsed / 86_400), 'day')
}
