import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import type { Chain } from '@/components/chain-manager'

const PERFIL_ORQUESTADOR_KEY = ['labcron', 'orquestador-perfil']

const nombreValido = (name: string): boolean => /^[a-zA-Z0-9_-]+$/.test(name)

export function ProfileOrchestrator({ profile, profiles }: {
  profile: Chain
  profiles: { data: Chain[] | undefined; isPending: boolean; isError: boolean }
}) {
  const { t } = useI18n()
  const queryClient = useQueryClient()

  const claudeConfig = useQuery({
    queryKey: [...PERFIL_ORQUESTADOR_KEY, 'claude'],
    queryFn: () => apiFetch<{ perfilId: number | null }>(`/api/labcron/orquestador-perfil/claude`),
  })

  const codexConfig = useQuery({
    queryKey: [...PERFIL_ORQUESTADOR_KEY, 'codex'],
    queryFn: () => apiFetch<{ perfilId: number | null }>(`/api/labcron/orquestador-perfil/codex`),
  })

  const claudePerfilId = claudeConfig.data?.perfilId ?? null
  const codexPerfilId = codexConfig.data?.perfilId ?? null

  const claudePerfilActivo = profiles.data?.find(p => p.id === claudePerfilId)
  const codexPerfilActivo = profiles.data?.find(p => p.id === codexPerfilId)

  const claudeOtherProfile = claudePerfilActivo && claudePerfilActivo.id !== profile.id ? claudePerfilActivo : null
  const codexOtherProfile = codexPerfilActivo && codexPerfilActivo.id !== profile.id ? codexPerfilActivo : null

  const claudeActivo = claudePerfilId === profile.id
  const codexActivo = codexPerfilId === profile.id

  const claudeValido = nombreValido(profile.name)
  const codexValido = nombreValido(profile.name)

  const updateClaude = useMutation({
    mutationKey: [...PERFIL_ORQUESTADOR_KEY, 'claude', 'update'],
    mutationFn: (perfilId: number | null) =>
      apiFetch(`/api/labcron/orquestador-perfil/claude`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ perfilId }),
      }),
    onSuccess: (_, perfilId) => {
      queryClient.invalidateQueries({ queryKey: PERFIL_ORQUESTADOR_KEY })
      if (perfilId === null) {
        queryClient.invalidateQueries({ queryKey: ['labcron', 'orquestador-perfil', 'claude'] })
      }
    },
  })

  const updateCodex = useMutation({
    mutationKey: [...PERFIL_ORQUESTADOR_KEY, 'codex', 'update'],
    mutationFn: (perfilId: number | null) =>
      apiFetch(`/api/labcron/orquestador-perfil/codex`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ perfilId }),
      }),
    onSuccess: (_, perfilId) => {
      queryClient.invalidateQueries({ queryKey: PERFIL_ORQUESTADOR_KEY })
      if (perfilId === null) {
        queryClient.invalidateQueries({ queryKey: ['labcron', 'orquestador-perfil', 'codex'] })
      }
    },
  })

  const busy = updateClaude.isPending || updateCodex.isPending

  return (
    <section className="space-y-3 rounded-lg border bg-muted/30 p-4 text-sm">
      <h3 className="font-medium">{t('orquestador.profileTitle')}</h3>
      <div className="space-y-2">
        <OrchestratorRow
          provider="claude"
          name="Claude"
          active={claudeActivo}
          valid={claudeValido}
          otherProfile={claudeOtherProfile}
          disabled={busy || claudeConfig.isPending || claudeConfig.isError}
          onToggle={checked => {
            if (checked && claudeValido) {
              updateClaude.mutate(profile.id)
            } else if (!checked) {
              updateClaude.mutate(null)
            }
          }}
        />
        <OrchestratorRow
          provider="codex"
          name="Codex"
          active={codexActivo}
          valid={codexValido}
          otherProfile={codexOtherProfile}
          disabled={busy || codexConfig.isPending || codexConfig.isError}
          onToggle={checked => {
            if (checked && codexValido) {
              updateCodex.mutate(profile.id)
            } else if (!checked) {
              updateCodex.mutate(null)
            }
          }}
        />
      </div>
    </section>
  )
}

function OrchestratorRow({
  provider, name, active, valid, otherProfile, disabled, onToggle,
}: {
  provider: 'claude' | 'codex'
  name: string
  active: boolean
  valid: boolean
  otherProfile: Chain | null
  disabled: boolean
  onToggle: (checked: boolean) => void
}) {
  const { t } = useI18n()

  return (
    <div className="flex items-center justify-between gap-2">
      <div className="space-y-0.5">
        <div className="font-medium">{t('orquestador.orchestrator', { name })}</div>
        {otherProfile && (
          <p className="text-xs text-muted-foreground">
            {t('orquestador.profileReplace', { profile: otherProfile.name })}
          </p>
        )}
        {!valid && active && (
          <p className="text-xs text-muted-foreground">
            {t('orquestador.profileInvalid')}
          </p>
        )}
      </div>
      <Switch
        checked={active}
        disabled={disabled || !valid}
        onCheckedChange={onToggle}
        aria-label={t('orquestador.toggleProfile', { name, provider })}
      />
    </div>
  )
}