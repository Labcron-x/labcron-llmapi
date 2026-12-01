import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Chain } from '@/components/chain-manager'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'

type Provider = 'claude' | 'codex'

// Same rule the server applies before a profile name becomes a model id (`auto:<name>`).
const validName = (name: string) => /^[a-zA-Z0-9_-]+$/.test(name)

export function ProfileOrchestrator({ profile, profiles }: { profile: Chain; profiles: { data: Chain[] | undefined } }) {
  const { t } = useI18n()
  return (
    <section className="space-y-3 rounded-lg border bg-muted/30 p-4 text-sm">
      <h3 className="font-medium">{t('orquestador.profileTitle')}</h3>
      <OrchestratorRow provider="claude" name="Claude" profile={profile} all={profiles.data} />
      <OrchestratorRow provider="codex" name="Codex" profile={profile} all={profiles.data} />
      <p className="text-xs text-muted-foreground">{t('modelConfig.orchestratorHelp')}</p>
    </section>
  )
}

function OrchestratorRow({ provider, name, profile, all }: { provider: Provider; name: string; profile: Chain; all: Chain[] | undefined }) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  // Same query key as the Status card and /orquestador, so all three stay in sync.
  const queryKey = ['labcron', 'orquestador-perfil', provider]
  const url = `/api/labcron/orquestador-perfil/${provider}`
  const config = useQuery({ queryKey, queryFn: () => apiFetch<{ perfilId: number | null }>(url), refetchInterval: 10_000 })
  const save = useMutation({
    mutationFn: (perfilId: number | null) => apiFetch(url, { method: 'PUT', body: JSON.stringify({ perfilId }) }),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  })
  const activeId = config.data?.perfilId ?? null
  const active = activeId === profile.id
  const other = !active && activeId !== null ? all?.find(item => item.id === activeId) : undefined
  const valid = validName(profile.name)

  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 space-y-0.5">
        <div className="font-medium">{t('modelConfig.orchestrator', { name })}</div>
        <div className="flex items-center gap-2 text-muted-foreground">
          {!config.isPending && !config.isError && (
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${active ? 'bg-emerald-500' : 'bg-gray-400'}`} />
          )}
          {config.isError ? t('errors.boundaryTitle')
            : config.isPending ? t('common.loading')
            : active ? t('modelConfig.activeWith', { profile: profile.name })
            : other ? t('modelConfig.activeWith', { profile: other.name })
            : t('orquestador.profileDisabled')}
        </div>
        {other && valid && <p className="text-xs text-muted-foreground">{t('modelConfig.replacesOther', { profile: other.name })}</p>}
        {!valid && <p className="text-xs text-amber-800 dark:text-amber-300">{t('orquestador.profileInvalid')}</p>}
      </div>
      <Switch checked={active} disabled={save.isPending || config.isPending || config.isError || (!active && !valid)}
        aria-label={t('orquestador.toggleProfile', { name })}
        onCheckedChange={checked => save.mutate(checked ? profile.id : null)} />
    </div>
  )
}
