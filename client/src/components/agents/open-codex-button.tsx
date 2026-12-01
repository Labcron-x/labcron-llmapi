import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { apiFetch, type ApiError } from '@/lib/api'

export function OpenCodexButton() {
  const { t } = useI18n()
  const [folder, setFolder] = useState<string>()
  const projects = useQuery<{ carpetas: string[]; puedeAbrir: boolean }>({
    queryKey: ['labcron', 'proyectos', 'agents'],
    queryFn: () => apiFetch('/api/labcron/proyectos'),
  })
  const open = useMutation({
    mutationFn: (cwd: string) => apiFetch<{ ok: true }>('/api/labcron/codex-nuevo', {
      method: 'POST',
      body: JSON.stringify(cwd ? { cwd } : {}),
    }),
  })
  const folders = projects.data?.carpetas ?? []
  const cwd = folder === '' || (folder !== undefined && folders.includes(folder)) ? folder : (folders[0] ?? '')
  const loading = projects.isPending || open.isPending
  const localOnly = projects.data?.puedeAbrir === false || (open.error as ApiError | null)?.status === 403

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label={t('orquestador.projectFolder')}
          className="h-8 min-w-0 max-w-full flex-1 truncate rounded-lg border bg-background px-2 text-xs"
          value={cwd}
          title={cwd || undefined}
          disabled={loading || !folders.length || localOnly}
          onChange={event => setFolder(event.target.value)}
        >
          <option value="">{t('agents.openCodex.home')}</option>
          {folders.map(path => <option key={path} value={path}>{path}</option>)}
        </select>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-auto min-h-8 max-w-full whitespace-normal py-1"
          disabled={loading || projects.isError || !projects.data?.puedeAbrir || localOnly}
          onClick={() => open.mutate(cwd)}
        >
          {t('agents.openCodex.button')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t('agents.openCodex.help')}</p>
      {loading && <p role="status" className="text-xs text-muted-foreground">{t('common.loading')}</p>}
      {localOnly && <p role="status" className="text-xs text-muted-foreground">{t('agents.openCodex.localOnly')}</p>}
      {projects.isError && <p role="alert" className="text-xs text-destructive">{t('orquestador.projectsError')}</p>}
      {open.isError && !localOnly && <p role="alert" className="text-xs text-destructive">{t('agents.openCodex.error')}</p>}
    </div>
  )
}
