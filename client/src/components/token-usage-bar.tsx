import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useI18n } from '@/i18n'
import { buildBudgetLegend } from '@/lib/budget-legend'
import { formatPercent, formatTokens, platformColors, type TokenUsageData } from '@/lib/routing'

const LEGEND_COLLAPSED_PX = 126
const KEYLESS_COLOR = '#ec4899'
// Compacto: 6 filas de leyenda (6 × 16 px de línea + 5 × 6 px de separación).
const LEGEND_COLLAPSED_COMPACT_PX = 126

// The monthly token budget: a stacked bar of every configured model's remaining
// allowance, and under it one flat legend of models, smartest first. No
// provider headers — the provider pool grouping (#1010) made the first thing on
// the Models page read as "arranged by provider"; pool quota readings live on
// each model's own page instead.
// compacto: versión angosta para la tarjeta del Router en Arranque (cifra más chica y leyenda en una columna).
export function TokenUsageBar({ data, compacto = false }: { data: TokenUsageData; compacto?: boolean }) {
  const { t } = useI18n()
  const { totalBudget, totalUsed, models } = data
  const remaining = Math.max(0, totalBudget - totalUsed)
  const remainingPct = totalBudget > 0 ? formatPercent(remaining / totalBudget) : '0%'
  const usedPct = totalBudget > 0 ? Math.min(100, (totalUsed / totalBudget) * 100) : 0

  const { rows, unpublishedCount } = buildBudgetLegend(models, totalBudget)
  // «IA Sin API»: proveedores sin key, sin cuota publicada. Fila aparte con el estimado del mes (no entra en el total).
  const keyless = data.keyless && data.keyless.models > 0 ? data.keyless : null
  const hasKeyless = keyless !== null

  const collapsedPx = compacto ? LEGEND_COLLAPSED_COMPACT_PX : LEGEND_COLLAPSED_PX
  const [expanded, setExpanded] = useState(false)
  const [collapsible, setCollapsible] = useState(false)
  // The legend's full height, measured in the effect (refs are not read during
  // render) so the expanded max-height animates to the real size.
  const [fullHeight, setFullHeight] = useState<number>()
  const legendRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = legendRef.current
    if (!el) return
    const check = () => {
      setFullHeight(el.scrollHeight)
      setCollapsible(el.scrollHeight > collapsedPx + 1)
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [rows.length, unpublishedCount, collapsedPx, hasKeyless])

  return (
    <section className={`rounded-3xl border bg-card ${compacto ? 'p-4' : 'p-5'}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-3">
        <h2 className="text-sm font-medium">{t('models.monthlyTokenBudget')}</h2>
        <span className="text-base text-muted-foreground tabular-nums">
          <span className="text-foreground font-medium whitespace-nowrap leading-none" style={{ fontSize: compacto ? '32px' : '40px' }}>{formatTokens(remaining)}</span> {t('models.tokensWord')} {t('models.remaining')}
          <span className="mx-1.5">·</span>
          {remainingPct} {t('models.of')} {formatTokens(totalBudget)}
          {totalUsed > 0 && (
            <>
              <span className="mx-1.5">·</span>
              {/* Say out loud what this number counts (#887): it is not the
                  analytics total, and custom endpoints are in it. */}
              <span className="cursor-help underline decoration-dotted underline-offset-2" title={t('models.usedScopeHint')}>
                <span className="text-foreground font-medium">{formatTokens(totalUsed)}</span> {t('models.used')}
              </span>
            </>
          )}
        </span>
      </div>

      <div className="flex h-2.5 rounded-full overflow-hidden bg-muted">
        {rows.map(m => (
          <div
            key={m.modelDbId ?? `${m.platform}:${m.modelId ?? m.displayName}`}
            title={`${m.displayName} (${m.platform}): ${formatTokens(m.remainingTokens)} ${t('models.remaining')}, ${formatTokens(m.usedTokens)} ${t('models.used')}`}
            style={{
              width: `${m.widthPct}%`,
              backgroundColor: platformColors[m.platform] ?? '#94a3b8',
            }}
          />
        ))}
        {totalUsed > 0 && (
          <div
            title={`Used: ${formatTokens(totalUsed)}`}
            className="bg-muted-foreground/30"
            style={{ width: `${usedPct}%` }}
          />
        )}
      </div>

      <div
        ref={legendRef}
        className="mt-4 overflow-hidden transition-[max-height] duration-300 ease-in-out"
        style={collapsible ? { maxHeight: expanded ? fullHeight : collapsedPx } : undefined}
      >
        <div className={`grid grid-cols-1 gap-x-5 gap-y-1.5 text-xs tabular-nums ${compacto ? '' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
          {keyless && (
            <div className="flex items-center gap-2 min-w-0">
              <span className="size-2 rounded-sm flex-shrink-0" style={{ backgroundColor: KEYLESS_COLOR }} />
              <span className="truncate">{t('models.keylessRow')}</span>
              <span className="flex-1" />
              <span
                className="font-mono text-muted-foreground"
                title={t('models.keylessRowTitle', { count: keyless.models, used: formatTokens(keyless.used) })}
              >
                {keyless.estimate > 0 ? (
                  <>≈{formatTokens(Math.max(0, keyless.estimate - keyless.used))}<span className="mx-0.5">/</span>≈{formatTokens(keyless.estimate)}</>
                ) : '—'}
              </span>
            </div>
          )}
          {rows.map(m => (
            <div key={m.modelDbId ?? `${m.platform}:${m.modelId ?? m.displayName}`} className="flex items-center gap-2 min-w-0">
              <span
                className="size-2 rounded-sm flex-shrink-0"
                style={{ backgroundColor: platformColors[m.platform] ?? '#94a3b8' }}
              />
              <span className="truncate">{m.displayName}</span>
              <span className="flex-1" />
              {/* remaining / budget: a bare remaining figure gives no sense of
                  how much of the allowance is gone (#887). */}
              <span
                className="font-mono text-muted-foreground"
                title={t('models.legendRemainingTitle', { name: m.displayName, platform: m.platform })}
              >
                {formatTokens(m.remainingTokens)}<span className="mx-0.5">/</span>{formatTokens(m.budget)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Outside the collapsible box on purpose: it is a summary of what the
          legend is NOT showing, so it has to stay visible while collapsed. */}
      {unpublishedCount > 0 && (
        <p className="mt-1.5 text-xs text-muted-foreground" title={t('models.noPublishedQuotaTitle')}>
          {t('models.noPublishedQuota', { count: unpublishedCount })}
          {(data.unbudgetedUsed ?? 0) > 0 && <> · {t('models.unbudgetedUsed', { used: formatTokens(data.unbudgetedUsed ?? 0) })}</>}
        </p>
      )}

      {collapsible && (
        <button
          onClick={() => setExpanded(e => !e)}
          className="mt-2 flex w-full items-center justify-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          {expanded ? t('models.showLess') : t('models.showAllModels', { count: rows.length })}
          <ChevronDown className={`size-3.5 transition-transform duration-300 ${expanded ? 'rotate-180' : ''}`} />
        </button>
      )}
    </section>
  )
}
