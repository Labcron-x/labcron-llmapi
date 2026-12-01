import { useQuery } from '@tanstack/react-query'
import { ProveedoresPasoAPaso } from '@/components/labcron-setup-wizard'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'

// "Paso a paso" section at the top of the Providers tab: the same provider cards as the welcome wizard
// (how to get the key, Sacar key, Pegar key, status light). The light turns green by itself once a
// pasted key is saved and checked, so the list refreshes every few seconds.
export function ProviderGuide() {
  const { t } = useI18n()
  const keys = useQuery<Parameters<typeof ProveedoresPasoAPaso>[0]['keys']>({
    queryKey: ['keys'],
    queryFn: () => apiFetch('/api/keys'),
    refetchInterval: 4000,
  })
  return (
    <section className="space-y-3" aria-label={t('keys.paneStepByStep')}>
      <div>
        <h2 className="text-base font-semibold">{t('keys.paneStepByStep')}</h2>
        <p className="text-sm text-muted-foreground">{t('keys.guideIntro')}</p>
      </div>
      <ProveedoresPasoAPaso keys={keys.data} />
    </section>
  )
}
