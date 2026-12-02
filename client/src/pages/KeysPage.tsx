import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'
import { invalidateSearchQueries } from '@/lib/search'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { PageHeader } from '@/components/page-header'
import type { ApiKey, Platform } from '../../../shared/types'
import { Plus, Download, Upload, Info, X } from 'lucide-react'
import { useI18n } from '@/i18n'
import { LISTED_PLATFORMS, type HealthData } from '@/components/keys/shared'
import { QuotaSignalsSection } from '@/components/keys/quota-signals-section'
import { UnifiedKeySection } from '@/components/keys/unified-key-section'
import { ClientProfilesSection } from '@/components/keys/client-profiles-section'
import { ProxySettingsSection } from '@/components/keys/proxy-settings-section'
import { BackupsSection } from '@/components/keys/backups-section'
import { AnthropicSection } from '@/components/keys/anthropic-section'
import { contarProblemas } from '@/components/keys/problemas'
import { ProviderList } from '@/components/keys/provider-list'
import { ProviderChecklistSection } from '@/components/keys/provider-checklist-section'
import { KeylessNotice } from '@/components/keys/keyless-notice'
import { AddKeyDialog } from '@/components/keys/add-key-dialog'
import { ProviderGuide } from '@/components/keys/provider-guide'
import { ExportKeysDialog } from '@/components/keys/export-keys-dialog'
import { AgentCompatibilitySection } from '@/components/keys/agent-compatibility-section'

type KeysTab = 'providers' | 'health' | 'quotaSignals' | 'apiKey' | 'anthropic' | 'agents'

const SIN_KEY_AVISO = 'Los marcados como "sin key" son servicios gratis que no piden registro; vienen activados para que Labcron funcione desde el primer minuto. Son limitados (pocos modelos, algunos lentos). Para más capacidad, agrega keys gratis (Groq, Gemini, Cerebras, OpenRouter…) con el ⚙ Asistente de configuración. Para que Codex y los agentes usen Labcron, copia la clave unificada y guárdala con labcron-llm.sh clave <clave>.'

function AvisoSinKey() {
  const [visible, setVisible] = useState(() => {
    try {
      return localStorage.getItem('labcron.aviso.sinkey') !== '1'
    } catch {
      return true
    }
  })
  if (!visible) return null
  const close = () => {
    try {
      localStorage.setItem('labcron.aviso.sinkey', '1')
    } catch {
      void 0
    }
    setVisible(false)
  }
  return (
    <div className="flex items-start gap-3 rounded-xl border border-sky-500/30 bg-sky-500/5 p-3" role="status">
      <Info className="mt-0.5 size-4 flex-shrink-0 text-sky-700 dark:text-sky-300" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">Ya tienes proveedores activos sin poner ninguna key</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{SIN_KEY_AVISO}</p>
      </div>
      <button
        type="button"
        aria-label="Cerrar aviso"
        onClick={close}
        className="rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
    </div>
  )
}

export default function KeysPage() {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<KeysTab>('providers')
  // `/keys?add=<platform>` opens Add key preselected to that provider, so other
  // pages can send the user straight to the one key they need (e.g. the
  // Decision routing setup guide, #1354). Unknown values are ignored.
  const [searchParams, setSearchParams] = useSearchParams()
  const linkedPlatform = LISTED_PLATFORMS.find(p => p.value === searchParams.get('add'))?.value
  const [addOpen, setAddOpen] = useState(linkedPlatform !== undefined)
  // Provider the Add key dialog opens preselected to, when the add flow was
  // entered from a checklist chip (or a link) rather than the generic Add key button.
  const [addPlatform, setAddPlatform] = useState<Platform | ''>(linkedPlatform ?? '')
  // Pane opened by the header's "Importar claves" / "Endpoint personalizado" buttons.
  const [addPane, setAddPane] = useState<'import' | 'custom' | undefined>(undefined)
  // Drop the param once read, so closing the dialog and reloading does not reopen it.
  useEffect(() => {
    if (searchParams.has('add')) setSearchParams(prev => { prev.delete('add'); return prev }, { replace: true })
  }, [searchParams, setSearchParams])
  const [exportOpen, setExportOpen] = useState(false)

  const openAddKey = (platform: Platform | '' = '', pane?: 'import' | 'custom') => {
    setAddPlatform(platform)
    setAddPane(pane)
    setAddOpen(true)
  }

  // The header uses the same keys and health queries as ProviderList.
  const { data: keys = [] } = useQuery<ApiKey[]>({
    queryKey: ['keys'],
    queryFn: () => apiFetch('/api/keys'),
  })

  const { data: healthData } = useQuery<HealthData>({
    queryKey: ['health'],
    queryFn: () => apiFetch('/api/health'),
    refetchInterval: 30000,
  })

  const { data: providersData } = useQuery<{ summary: { total: number; configured: number; unconfigured: number } }>({
    queryKey: ['keys-providers'],
    queryFn: () => apiFetch('/api/keys/providers'),
  })
  const providerSummary = providersData?.summary
  const { proveedores, claves } = contarProblemas(keys, healthData?.keys)
  const problemasTitle = proveedores > 0
    ? `${proveedores} ${proveedores === 1 ? 'proveedor' : 'proveedores'} con problemas (${claves} ${claves === 1 ? 'clave' : 'claves'})`
    : undefined

  const checkAll = useMutation({
    mutationFn: () => apiFetch('/api/health/check-all', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['health'] })
      queryClient.invalidateQueries({ queryKey: ['keys'] })
      invalidateSearchQueries(queryClient)
    },
  })

  return (
    <div>
      {/* Title on its own row; tabs and actions get a second full-width row so they do not squeeze the header. */}
      <PageHeader title={t('keys.pageTitle')} description={t('keys.pageDescription')} divider={false} />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b pb-6">
        <SegmentedControl
          value={tab}
          onValueChange={setTab}
          options={[
            {
              value: 'providers',
              label: t('keys.tabProviders'),
              badge: providerSummary?.total,
              badgeTitle: providerSummary && t('keys.checklistSummary', {
                configured: providerSummary.configured,
                total: providerSummary.total,
              }),
            },
            {
              value: 'health',
              label: 'Salud de proveedores',
              badge: proveedores || undefined,
              badgeTitle: problemasTitle,
            },
            { value: 'quotaSignals', label: t('keys.tabQuotaSignals') },
            { value: 'apiKey', label: t('keys.tabApiKey') },
            { value: 'anthropic', label: t('keys.tabAnthropic') },
            { value: 'agents', label: t('keys.tabAgents') },
          ]}
          ariaLabel={t('keys.pageTitle')}
          className="w-full sm:w-auto"
        />
        <div className="flex max-w-full flex-wrap items-center gap-2">
          {(tab === 'health' || tab === 'quotaSignals') && keys.length > 0 && (
            <Button variant="outline" size="sm" onClick={() => checkAll.mutate()} disabled={checkAll.isPending}>
              {checkAll.isPending ? t('keys.checking') : t('keys.checkAll')}
            </Button>
          )}
          {keys.length > 0 && (
            <Button variant="outline" size="sm" onClick={() => setExportOpen(true)}>
              <Download className="size-3.5" />
              {t('keys.export')}
            </Button>
          )}
          {tab === 'providers' && (
            <>
              <Button variant="outline" size="sm" onClick={() => openAddKey('', 'import')}>
                <Upload className="size-3.5" />
                {t('keys.importButton')}
              </Button>
              <Button size="sm" onClick={() => openAddKey('', 'custom')}>
                <Plus className="size-3.5" />
                {t('keys.paneCustomEndpoint')}
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="space-y-8">
        {tab === 'apiKey' && (
          <>
            <UnifiedKeySection />
            <ClientProfilesSection />
            <ProxySettingsSection />
            <BackupsSection />
          </>
        )}

        {tab === 'anthropic' && <AnthropicSection />}
        {tab === 'agents' && <AgentCompatibilitySection />}

        {tab === 'quotaSignals' && (
          <QuotaSignalsSection states={healthData?.quotaStates ?? []} />
        )}

        {tab === 'providers' && (
          <>
            <ProviderGuide />
            <AvisoSinKey />
            <div className="flex flex-wrap items-start justify-between gap-3">
              <ProviderChecklistSection onAddKey={platform => openAddKey(platform as Platform)} />
              <KeylessNotice />
            </div>
          </>
        )}

        {tab === 'health' && <ProviderList onAddKey={platform => openAddKey(platform ?? '')} />}
      </div>

      <AddKeyDialog open={addOpen} onOpenChange={setAddOpen} initialPlatform={addPlatform || undefined} initialPane={addPane} />
      {/* Mounted only while open so the export flow always starts at step one
          and never retains a previously typed password. */}
      {exportOpen && <ExportKeysDialog open={exportOpen} onOpenChange={setExportOpen} />}
    </div>
  )
}
