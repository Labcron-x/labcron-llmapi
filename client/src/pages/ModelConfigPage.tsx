import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { statusLabelKey } from '@/components/keys/shared'
import { ActivateTemplate } from '@/components/model-config/activate-template'
import { ModelProfiles } from '@/components/model-config/model-profiles'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader } from '@/components/ui/card'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import type { ApiKey, Platform } from '../../../shared/types'

type Price = number | number[]

interface Template {
  id: string
  name: string
  baseUrl: string
  pricingUrl: string
  builtinPlatform?: Platform
  models: { id: string; input: Price; output: Price; freeTier?: boolean }[]
}

function originOf(baseUrl: string | null) {
  try {
    return baseUrl ? new URL(baseUrl).origin : null
  } catch {
    return null
  }
}

export default function ModelConfigPage() {
  const { t } = useI18n()
  const [tab, setTab] = useState<'profiles' | 'providers'>('profiles')
  const keys = useQuery({
    queryKey: ['keys'],
    queryFn: () => apiFetch<ApiKey[]>('/api/keys'),
    refetchInterval: 30_000,
  })
  return (
    <>
      <PageHeader
        title={t('nav.modelConfig')}
        actions={<Link to="/keys" className="text-sm text-muted-foreground underline-offset-4 hover:underline">{t('nav.keys')}</Link>}
      />
      <SegmentedControl
        value={tab}
        onValueChange={setTab}
        ariaLabel={t('nav.modelConfig')}
        className="mb-4"
        options={[
          { value: 'profiles', label: t('modelConfig.profiles') },
          { value: 'providers', label: t('keys.tabProviders') },
        ]}
      />
      {keys.isPending && <p role="status" className="mb-4 text-sm text-muted-foreground">{t('common.loading')}</p>}
      {keys.isError && (
        <p role="alert" className="mb-4 flex flex-wrap items-center gap-3 text-sm text-destructive">
          {t('nav.keys')} · {keys.error.message}
          <Button size="sm" variant="outline" onClick={() => void keys.refetch()}>{t('errors.tryAgain')}</Button>
        </p>
      )}
      <div role="tabpanel" aria-label={t('modelConfig.profiles')} hidden={tab !== 'profiles'}>
        <ModelProfiles keys={keys.data} />
      </div>
      {tab === 'providers' && (
        <div role="tabpanel" aria-label={t('keys.tabProviders')}><ProviderCatalog keys={keys.data} /></div>
      )}
    </>
  )
}

function ProviderCatalog({ keys }: { keys: ApiKey[] | undefined }) {
  const { t, locale } = useI18n()
  const catalog = useQuery({
    queryKey: ['model-config'],
    queryFn: () => apiFetch<Template[]>('/api/model-config'),
  })
  const usd = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' })
  const formatPrice = (price: Price) => Array.isArray(price) ? price.map(value => usd.format(value)).join('–') : usd.format(price)

  return (
    <>
      {catalog.isPending && <p role="status">{t('common.loading')}</p>}
      {catalog.isError && (
        <p role="alert" className="mb-4 flex flex-wrap items-center gap-3 text-sm text-destructive">
          {catalog.error.message}
          <Button size="sm" variant="outline" onClick={() => void catalog.refetch()}>{t('errors.tryAgain')}</Button>
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {catalog.data?.map(template => {
          const origin = originOf(template.baseUrl)
          const providerKeys = keys?.filter(key => !key.keyless && (
            key.platform === template.builtinPlatform ||
            (key.platform === 'custom' && origin !== null && originOf(key.baseUrl) === origin)
          ))
          return (
            <Card key={template.id}>
              <CardHeader>
                <h2 className="text-base font-semibold">{template.name}</h2>
                <code dir="ltr" className="break-all text-xs text-muted-foreground">{template.baseUrl}</code>
                <CardAction>
                  <ActivateTemplate name={template.name} baseUrl={template.baseUrl} models={template.models.map(model => model.id)} />
                </CardAction>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span dir="ltr">USD / 1M</span>
                    <a href={template.pricingUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">
                      {t('agents.documentation')} <ExternalLink className="size-3" aria-hidden />
                    </a>
                  </div>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('common.model')}</TableHead>
                        <TableHead className="text-end">{t('analytics.inputTokens')}</TableHead>
                        <TableHead className="text-end">{t('analytics.outputTokens')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {template.models.flatMap(model => {
                        const rates = [{ input: model.input, output: model.output }]
                        if (model.freeTier) rates.unshift({ input: 0, output: 0 })
                        return rates.map(rate => {
                          const free = rate.input === 0 && rate.output === 0
                          return (
                            <TableRow key={`${model.id}-${free}`}>
                              <TableCell className="whitespace-normal">
                                <code className="me-2 break-all">{model.id}</code>
                                <Badge variant={free ? 'secondary' : 'outline'}>{t(free ? 'modelConfig.free' : 'modelConfig.paid')}</Badge>
                              </TableCell>
                              <TableCell className="text-end tabular-nums">{formatPrice(rate.input)}</TableCell>
                              <TableCell className="text-end tabular-nums">{formatPrice(rate.output)}</TableCell>
                            </TableRow>
                          )
                        })
                      })}
                    </TableBody>
                  </Table>
                </div>
                <section className="border-t pt-3">
                  <h3 className="mb-2 text-sm font-medium">{t('nav.keys')}</h3>
                  {providerKeys?.length === 0 && <p className="text-xs text-muted-foreground">{t('keys.noProviderKeys')}</p>}
                  {providerKeys && providerKeys.length > 0 && (
                    <ul className="space-y-2">
                      {providerKeys.map(key => (
                        <li key={key.id} className="flex flex-wrap items-center gap-2 text-xs">
                          {key.label && <span>{key.label}</span>}
                          <code dir="ltr" className="text-muted-foreground">{key.maskedKey}</code>
                          <Badge variant="outline">{t(key.enabled ? statusLabelKey[key.status] ?? 'status.unchecked' : 'keys.filterDisabled')}</Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </>
  )
}
