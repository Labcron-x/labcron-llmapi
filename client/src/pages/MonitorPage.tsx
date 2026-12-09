import StrataMonitor from '@/components/local/strata-monitor'
import EgressAvailability from '@/components/egress-availability'
import { PageHeader } from '@/components/page-header'
import { useI18n } from '@/i18n'

export default function MonitorPage() {
  const { t } = useI18n()
  return (
    <div>
      <PageHeader title={t('nav.monitor')} />
      <StrataMonitor />
      <div className="mt-4">
        <EgressAvailability />
      </div>
    </div>
  )
}
