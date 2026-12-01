import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ModelProfiles } from '@/components/model-config/model-profiles'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import type { ApiKey } from '../../../shared/types'

export default function ModelConfigPage() {
  const { t } = useI18n()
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
      {keys.isPending && <p role="status" className="mb-4 text-sm text-muted-foreground">{t('common.loading')}</p>}
      {keys.isError && (
        <p role="alert" className="mb-4 flex flex-wrap items-center gap-3 text-sm text-destructive">
          {t('nav.keys')} · {keys.error.message}
          <Button size="sm" variant="outline" onClick={() => void keys.refetch()}>{t('errors.tryAgain')}</Button>
        </p>
      )}
      <ModelProfiles keys={keys.data} />
    </>
  )
}
