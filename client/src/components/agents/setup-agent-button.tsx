import { useId } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { apiFetch, type ApiError } from '@/lib/api'

type Action = 'details' | 'apply'

interface SetupResult {
  ok: true
  files: { path: string; changed: boolean; backupPath?: string }[]
  notes: string[]
}

export function SetupAgentButton({ tool, local, accessError }: {
  tool: string
  local: boolean | undefined
  accessError: boolean
}) {
  const { t } = useI18n()
  const statusId = useId()
  const setup = useMutation<SetupResult, ApiError, Action>({
    mutationFn: action => apiFetch('/api/agents/setup', {
      method: 'POST',
      body: JSON.stringify({ tool, action }),
    }),
  })
  const localOnly = local === false || setup.error?.status === 403
  const loading = setup.isPending || (local === undefined && !accessError)
  const missing = setup.error?.status === 501
  const error = accessError || setup.isError
  const preview = setup.variables === 'details' && setup.isSuccess && !localOnly
  const files = setup.data?.files ?? []
  const visibleFiles = preview ? files : files.filter(file => file.changed)

  return (
    <div className="space-y-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={local !== true || localOnly || loading || preview}
        aria-describedby={statusId}
        onClick={() => setup.mutate('details')}
      >
        {t('agents.setup.button')}
      </Button>
      <div id={statusId} className="space-y-2 text-xs text-muted-foreground" aria-live="polite">
        {loading && <p>{t('common.loading')}</p>}
        {localOnly && <p>{t('agents.setup.localOnly')}</p>}
        {error && !localOnly && <p role="alert" className="text-destructive">
          {t(missing ? 'agents.setup.cliMissing' : 'agents.setup.error')}
        </p>}
        {setup.data && !localOnly && <>
          <p className="font-medium text-foreground">
            {t(preview ? 'agents.connect.files' : visibleFiles.length ? 'agents.connect.saved' : 'agents.setup.unchanged')}
          </p>
          {visibleFiles.length > 0 && <ul className="space-y-1">
            {visibleFiles.map(file => <li key={file.path}>
              <code className="break-all">{file.path}</code>
              {preview && <div>{t(file.changed ? 'agents.setup.willChange' : 'agents.setup.unchanged')}</div>}
              {file.backupPath && <div>{t('backups.title')} <code className="break-all">{file.backupPath}</code></div>}
            </li>)}
          </ul>}
          {setup.data.notes.map((note, index) => <p key={index} className="whitespace-pre-wrap break-words" dir="auto">{note}</p>)}
        </>}
      </div>
      {preview && <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => setup.mutate('apply')}>{t('common.confirm')}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setup.reset()}>{t('common.cancel')}</Button>
      </div>}
    </div>
  )
}
