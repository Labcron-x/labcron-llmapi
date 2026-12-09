import { useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'

export type Verdict = {
  platform: string
  modelId: string
  keyId: number | null
  verdict: 'available' | 'region_blocked' | 'throttled' | 'unavailable' | 'lane_locked'
  httpStatus: number | null
  detail: string
  probedAtMs: number
  stale: boolean
}

export type EgressData = {
  country: string | null
  checkedAtMs: number | null
  verdicts: Verdict[]
}

const VERDICT_LABELS: Record<Verdict['verdict'], string> = {
  available: 'available',
  throttled: 'throttled',
  region_blocked: 'region_blocked',
  unavailable: 'unavailable',
  lane_locked: 'lane_locked',
}

function formatTimeAgo(ms: number) {
  const now = Date.now()
  const diff = now - ms
  const seconds = Math.floor(diff / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  if (hours >= 1) return `${hours}h`
  if (minutes >= 1) return `${minutes}m`
  return `< 1m`
}

function VerdictBadge({ verdict }: { verdict: Verdict }) {
  const { t } = useI18n()

  const isThrottled = verdict.verdict === 'throttled'

  const badgeClasses = verdict.verdict === 'available'
    ? 'bg-green-500/15 text-green-700 dark:text-green-300'
    : isThrottled
      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
      : 'bg-red-500/15 text-red-700 dark:text-red-300'

  const label = t(`egress.verdicts.${VERDICT_LABELS[verdict.verdict]}`)

  return (
    <Badge variant="outline" className={`${badgeClasses} text-xs`}>
      {label}
    </Badge>
  )
}

export default function EgressAvailability({ autoProbe }: { autoProbe?: boolean } = {}) {
  const { t } = useI18n()
  const queryClient = useQueryClient()

  const { data, isLoading, error } = useQuery<EgressData>({
    queryKey: ['egress'],
    queryFn: () => apiFetch('/api/health/egress'),
    staleTime: 30_000,
  })

  const probeMutation = useMutation({
    mutationFn: () => apiFetch<EgressData>('/api/health/egress/probe', { method: 'POST' }),
    onSuccess: (fresh: EgressData) => {
      queryClient.setQueryData(['egress'], fresh)
    },
  })

  const probedRef = useRef(false)
  useEffect(() => {
    if (autoProbe && !probedRef.current) {
      probedRef.current = true
      probeMutation.mutate()
    }
  }, [autoProbe, probeMutation])

  if (error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {error.message}
      </p>
    )
  }

  const country = data?.country ?? null
  const verdicts = data?.verdicts ?? []
  const isEmpty = verdicts.length === 0

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-baseline gap-2">
          <span className="text-sm font-medium text-muted-foreground">{t('egress.title')}</span>
          {country ? (
            <Badge variant="outline" className="text-xs">{country}</Badge>
          ) : (
            <span className="text-xs text-muted-foreground">—</span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {isLoading ? (
          <p className="text-sm text-muted-foreground">{t('egress.loading')}</p>
        ) : isEmpty ? (
          <p className="text-sm text-muted-foreground">{t('egress.empty')}</p>
        ) : (
          <ul role="list" className="space-y-2">
            {verdicts.map((v) => (
              <li key={`${v.platform}-${v.modelId}-${v.keyId ?? 'no-key'}`}>
                <div
                  className={`flex items-center gap-2 rounded-lg border p-2 text-sm ${
                    v.stale ? 'opacity-60' : ''
                  }`}
                  title={v.detail}
                >
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{v.platform} / {v.modelId}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatTimeAgo(v.probedAtMs)}
                    </p>
                  </div>
                  <VerdictBadge verdict={v} />
                </div>
              </li>
            ))}
          </ul>
        )}

          <Button
            variant="default"
            size="sm"
            onClick={() => probeMutation.mutate()}
            disabled={probeMutation.isPending}
          >
            {probeMutation.isPending ? t('egress.probing') : t('egress.probeNow')}
          </Button>

          <p className="text-xs text-muted-foreground">
            {t('egress.help')}
          </p>
      </CardContent>
    </Card>
  )
}
