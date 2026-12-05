import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import type { ApiKey } from '../../../../shared/types'
import {
  failureReasonCodes, rankPerformance, summarizePerformance,
  type Cost, type GroupBy, type PerformanceSample, type PerformanceTemplate, type Weights,
} from './performance-ranking'

const defaultWeights: Weights = { success: 50, speed: 25, cost: 25 }
const emptyDates = { from: '', to: '' }
const placeholder = '—'

export function ModelPerformance({ keys }: { keys: ApiKey[] | undefined }) {
  const { locale, t } = useI18n()
  const spanish = locale.startsWith('es')
  const [draft, setDraft] = useState(emptyDates)
  const [dates, setDates] = useState(emptyDates)
  const [groupBy, setGroupBy] = useState<GroupBy>('provider')
  const [weights, setWeights] = useState(defaultWeights)
  const inverted = Boolean(draft.from && draft.to && draft.from > draft.to)
  const params = new URLSearchParams()
  if (dates.from) params.set('from', dates.from)
  if (dates.to) params.set('to', dates.to)
  const search = params.toString()
  const query = useQuery({
    queryKey: ['model-config', 'performance', dates],
    queryFn: ({ signal }) => apiFetch<PerformanceSample[]>(
      `/api/model-config/performance${search ? `?${search}` : ''}`, { signal },
    ),
  })
  const catalog = useQuery({
    queryKey: ['model-config'],
    queryFn: () => apiFetch<PerformanceTemplate[]>('/api/model-config'),
  })
  const totals = useMemo(
    () => summarizePerformance(query.data ?? [], keys ?? [], catalog.data ?? [], groupBy),
    [query.data, keys, catalog.data, groupBy],
  )
  const rows = rankPerformance(totals, weights)
  const recommendation = rows.find(row => row.score != null && row.providerKnown && row.successes > 0
    && (weights.speed === 0 || row.p95 != null) && (weights.cost === 0 || row.costPerThousand != null))

  const number = new Intl.NumberFormat(locale)
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 })
  const score = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  const usd = new Intl.NumberFormat(locale, {
    style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 8,
  })
  const costLabel = spanish ? 'Costo estimado' : 'Estimated cost'
  const costPerThousandLabel = spanish ? 'Costo / 1.000 éxitos' : 'Cost / 1,000 successes'
  const labelForGroup = { provider: t('common.provider'), model: t('common.model'), key: t('nav.keys') }
  const weightLabels = {
    success: t('analytics.successRate'), speed: t('strategies.weightSpeed'), cost: costPerThousandLabel,
  }
  const formatCost = (value: Cost | null) => {
    if (value == null) return placeholder
    const min = usd.format(value.min)
    const max = usd.format(value.max)
    return min === max ? min : `${min}–${max}`
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-4">
            <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
              event.preventDefault()
              if (!inverted) setDates(draft)
            }}>
              <label className="grid gap-1.5 text-xs font-medium">
                {spanish ? 'Desde (UTC)' : 'From (UTC)'}
                <Input type="date" name="from" value={draft.from} max={draft.to || undefined}
                  onChange={event => setDraft({ ...draft, from: event.target.value })} />
              </label>
              <label className="grid gap-1.5 text-xs font-medium">
                {spanish ? 'Hasta (UTC)' : 'Through (UTC)'}
                <Input type="date" name="to" value={draft.to} min={draft.from || undefined}
                  onChange={event => setDraft({ ...draft, to: event.target.value })} />
              </label>
              <Button type="submit" size="sm" disabled={inverted}>{t('common.apply')}</Button>
            </form>
            <label className="grid gap-1.5 text-xs font-medium">
              {spanish ? 'Agrupar por' : 'Group by'}
              <select className="h-8 rounded-lg border border-input bg-card px-2 text-sm"
                value={groupBy} onChange={event => setGroupBy(event.target.value as GroupBy)}>
                {Object.entries(labelForGroup).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          <fieldset className="grid gap-x-5 gap-y-2 border-t pt-3 sm:grid-cols-3">
            <legend className="pe-2 text-sm font-medium">{t('strategies.customWeights')}</legend>
            {(Object.keys(weights) as (keyof Weights)[]).map(metric => (
              <label key={metric} className="grid gap-1.5 text-xs font-medium">
                <span className="flex justify-between gap-2">
                  {weightLabels[metric]} <span aria-hidden="true">{weights[metric]}</span>
                </span>
                <input type="range" name={metric} className="w-full accent-primary" min={0} max={100} value={weights[metric]}
                  onChange={event => setWeights({ ...weights, [metric]: Number(event.target.value) })} />
              </label>
            ))}
            {Object.values(weights).every(weight => weight === 0) && (
              <p role="status" className="text-xs text-muted-foreground sm:col-span-3">{t('strategies.weightRequired')}</p>
            )}
          </fieldset>
        </CardContent>
      </Card>

      {query.isPending && <p role="status" className="text-sm text-muted-foreground">{t('common.loading')}</p>}
      {query.isError && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          {query.error.message}
          <Button size="sm" variant="outline" onClick={() => void query.refetch()}>{t('errors.tryAgain')}</Button>
        </p>
      )}
      {query.isSuccess && rows.length === 0 && <p role="status" className="text-sm text-muted-foreground">{t('common.noData')}</p>}
      {rows.length > 0 && (
        <>
          <Card>
            <CardHeader aria-live="polite">
              <h2 className="text-sm font-medium">{spanish ? 'Recomendación de inversión' : 'Investment recommendation'}</h2>
              {recommendation ? (
                <>
                  <p className="break-words text-base font-semibold">
                    {[recommendation.provider, recommendation.model, recommendation.keyLabel].filter(Boolean).join(' · ')}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t('common.success')}{' '}
                    {number.format(recommendation.successes)} / {number.format(recommendation.requests)} ·{' '}
                    {costPerThousandLabel} {formatCost(recommendation.costPerThousand)}
                  </p>
                </>
              ) : <p className="text-xs text-muted-foreground">{t('common.noData')}</p>}
            </CardHeader>
          </Card>
          <Card>
            <CardContent className="space-y-3">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">#</TableHead>
                    <TableHead scope="col">{t('common.provider')}</TableHead>
                    {groupBy === 'model' && <TableHead scope="col">{t('common.model')}</TableHead>}
                    {groupBy === 'key' && <TableHead scope="col">{t('nav.keys')}</TableHead>}
                    {[
                      t('analytics.requests'), t('analytics.successRate'),
                      `${t('analytics.latency')} p50 (ms)`, `${t('analytics.latency')} p95 (ms)`,
                      t('analytics.inputTokens'), t('analytics.outputTokens'),
                      costLabel, costPerThousandLabel, t('strategies.scoreColumn'),
                    ].map(label => <TableHead scope="col" className="text-end" key={label}>{label}</TableHead>)}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row, index) => {
                    const reasons = failureReasonCodes.flatMap(reason => {
                      const count = row.failureReasons[reason]
                      return count ? [{ reason, count }] : []
                    }).sort((a, b) => b.count - a.count).map(({ reason, count }) =>
                      `${t(`analytics.failureReasons.${reason}`)} ${number.format(count)}`,
                    )
                    return (
                      <TableRow key={row.id} className="tabular-nums">
                        <TableCell>{row.score == null ? placeholder : number.format(index + 1)}</TableCell>
                        <TableCell>
                          {row.provider}
                          {groupBy !== 'key' && row.keyLabel && <span className="ms-2 text-muted-foreground">{row.keyLabel}</span>}
                        </TableCell>
                        {groupBy === 'model' && <TableCell><code dir="ltr">{row.model}</code></TableCell>}
                        {groupBy === 'key' && <TableCell>{row.keyLabel ?? t('models.noKey')}</TableCell>}
                        <TableCell className="text-end">{number.format(row.requests)}</TableCell>
                        <TableCell className="text-end" title={reasons.length ? reasons.join(' · ') : undefined}>
                          {percent.format(row.successRate)}
                          {reasons.length > 0 && (
                            <div className="text-xs text-muted-foreground">{reasons.slice(0, 2).join(' · ')}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-end">{row.p50 == null ? placeholder : number.format(row.p50)}</TableCell>
                        <TableCell className="text-end">{row.p95 == null ? placeholder : number.format(row.p95)}</TableCell>
                        <TableCell className="text-end">{number.format(row.inputTokens)}</TableCell>
                        <TableCell className="text-end">{number.format(row.outputTokens)}</TableCell>
                        <TableCell className="text-end">{formatCost(row.cost)}</TableCell>
                        <TableCell className="text-end">{formatCost(row.costPerThousand)}</TableCell>
                        <TableCell className="text-end font-semibold">{row.score == null ? placeholder : score.format(row.score)}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
              <p className="text-xs text-muted-foreground">
                {spanish
                  ? 'Historial conservado. La latencia mide respuestas exitosas. Los costos en USD aplican tarifas de referencia a los tokens registrados. La puntuación usa el p95 y el extremo superior del costo por 1.000 éxitos.'
                  : 'Retained history. Latency measures successful responses. USD costs apply reference rates to logged tokens. Scores use p95 and the upper end of cost per 1,000 successes.'}
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
