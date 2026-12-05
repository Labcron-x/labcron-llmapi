import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, ExternalLink, Loader2 } from 'lucide-react'
import type {
  ReaAgentStatus,
  ReaAnalyzeRequest,
  ReaAnalyzeResponse,
  ReaConnectResponse,
  ReaMcpSetting,
  ReaStatus,
} from '@freellmapi/shared/rea.js'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import { useI18n } from '@/i18n'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export default function ReaPage() {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [path, setPath] = useState('')
  const [analysis, setAnalysis] = useState<ReaAnalyzeResponse | null>(null)
  const [analysisError, setAnalysisError] = useState<string | null>(null)
  const buildStarted = useRef(false)

  const status = useQuery<ReaStatus>({
    queryKey: ['rea', 'status'],
    queryFn: () => apiFetch('/api/rea/status'),
    refetchInterval: ({ state: { data } }) =>
      data &&
      (data.build.running ||
        (data.mcp.enabled && !data.mcp.running) ||
        (data.mcp.enabled && data.mcp.running && data.mcp.tools === 0 && !data.mcp.error))
        ? 2000
        : false,
  })

  const reaStatus = status.data
  const vendored = reaStatus?.vendored === true
  const available = reaStatus?.available === true

  const mcp = useQuery<ReaMcpSetting>({
    queryKey: ['rea', 'mcp'],
    queryFn: () => apiFetch('/api/rea/mcp'),
    enabled: vendored,
  })

  const agents = useQuery<ReaAgentStatus[]>({
    queryKey: ['rea', 'agents'],
    queryFn: () => apiFetch('/api/rea/agents'),
    enabled: available,
  })

  const build = useMutation({
    mutationFn: () => apiFetch<ReaStatus>('/api/rea/build', { method: 'POST' }),
    onMutate: () => { buildStarted.current = true },
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ['rea', 'status'] }) },
    onError: () => { buildStarted.current = false },
  })

  useEffect(() => {
    if (!reaStatus || !buildStarted.current) return
    if (reaStatus.build.running || reaStatus.build.ok === null) return
    buildStarted.current = false
    if (reaStatus.build.ok) toast.success(t('rea.buildSuccess'))
    else toast.error(t('rea.buildFailed'))
  }, [reaStatus, t])

  const setMcp = useMutation({
    mutationFn: (enabled: boolean) =>
      apiFetch<ReaMcpSetting>('/api/rea/mcp', { method: 'PUT', body: JSON.stringify({ enabled }) }),
    meta: { silenceToast: true },
    onSuccess: (data) => {
      queryClient.setQueryData(['rea', 'mcp'], data)
      void queryClient.invalidateQueries({ queryKey: ['rea', 'status'] })
    },
    onError: (error: unknown) => toast.error(`${t('rea.mcpSaveError')} ${errorMessage(error)}`),
  })

  const connect = useMutation({
    mutationFn: (id: string) =>
      apiFetch<ReaConnectResponse>(`/api/rea/agents/${id}/connect`, { method: 'POST' }),
    meta: { silenceToast: true },
    onSuccess: (res) => {
      toast.success(t('rea.connectSuccess', { detail: res.detail }))
      void queryClient.invalidateQueries({ queryKey: ['rea', 'agents'] })
    },
    onError: (error: unknown) => toast.error(t('rea.connectError', { detail: errorMessage(error) })),
  })

  const analyze = useMutation<ReaAnalyzeResponse, unknown, ReaAnalyzeRequest>({
    mutationFn: (body) =>
      apiFetch<ReaAnalyzeResponse>('/api/rea/analyze', { method: 'POST', body: JSON.stringify(body) }),
    meta: { silenceToast: true },
    onMutate: () => {
      setAnalysis(null)
      setAnalysisError(null)
    },
    onSuccess: (res) => {
      if (!res.ok) {
        setAnalysisError(res.error ?? t('rea.analyzeError'))
        return
      }
      setAnalysis(res)
    },
    onError: (error: unknown) => setAnalysisError(errorMessage(error)),
  })

  function onAnalyze(event: FormEvent) {
    event.preventDefault()
    if (!available || !path.trim() || analyze.isPending) return
    analyze.mutate({ path: path.trim() })
  }

  function downloadJson() {
    if (!analysis) return
    const blob = new Blob([JSON.stringify(analysis.result, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'rea-analysis.json'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div>
      <PageHeader title={t('rea.title')} description={t('rea.intro')} />

      {status.isLoading ? (
        <p className="text-sm text-muted-foreground">{t('common.loading')}</p>
      ) : status.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t('rea.statusLoadError')} {errorMessage(status.error)}
        </p>
      ) : reaStatus ? (
        !vendored ? (
          <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
            {t('rea.notVendored')}
          </p>
        ) : (
          <div className="space-y-6">
            {reaStatus.upstream && (
              <p className="text-xs text-muted-foreground">
                {t('rea.version', { version: reaStatus.version ?? reaStatus.upstream.version })} ·{' '}
                {t('rea.commit', { commit: reaStatus.upstream.commit.slice(0, 7) })} ·{' '}
                {t('rea.license', { license: reaStatus.upstream.license })} ·{' '}
                <a
                  href="https://github.com/morluto/rea"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 underline"
                >
                  github.com/morluto/rea <ExternalLink className="size-3" />
                </a>{' '}
                ·{' '}
                <a
                  href="https://rea.tools"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 underline"
                >
                  rea.tools <ExternalLink className="size-3" />
                </a>
              </p>
            )}

            <section className="rounded-xl border p-4">
              <h2 className="text-sm font-semibold">{t('rea.statusTitle')}</h2>
              <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
                <div className="flex items-center gap-2">
                  <dt className="text-muted-foreground">{t('rea.vendored')}</dt>
                  <dd>
                    <Badge variant={vendored ? 'default' : 'outline'}>
                      {vendored ? t('rea.yes') : t('rea.no')}
                    </Badge>
                  </dd>
                </div>
                <div className="flex items-center gap-2">
                  <dt className="text-muted-foreground">{t('rea.built')}</dt>
                  <dd>
                    <Badge variant={reaStatus.built ? 'default' : 'outline'}>
                      {reaStatus.built ? t('rea.yes') : t('rea.no')}
                    </Badge>
                  </dd>
                </div>
                <div className="flex items-center gap-2">
                  <dt className="text-muted-foreground">{t('rea.node')}</dt>
                  <dd className="font-mono text-xs">{reaStatus.node.current}</dd>
                </div>
              </dl>

              {!reaStatus.node.ok && (
                <p
                  role="alert"
                  className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                >
                  {t('rea.nodeWarning', {
                    required: reaStatus.node.required ?? '?',
                    current: reaStatus.node.current,
                  })}
                </p>
              )}

              <div className="mt-3">
                <Button
                  onClick={() => build.mutate()}
                  disabled={!vendored || !reaStatus.node.ok || reaStatus.build.running || build.isPending}
                >
                  {reaStatus.build.running || build.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                  {reaStatus.build.running ? t('rea.building') : t('rea.build')}
                </Button>
              </div>

              {reaStatus.build.running && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs font-medium">{t('rea.buildLog')}</summary>
                  <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-muted p-3 text-xs">
                    {reaStatus.build.logTail}
                  </pre>
                </details>
              )}
            </section>

            {available && (
              <section className="rounded-xl border p-4">
                <h2 className="text-sm font-semibold">{t('rea.agentsTitle')}</h2>
                {agents.isLoading ? (
                  <p className="mt-3 text-sm text-muted-foreground">{t('common.loading')}</p>
                ) : agents.isError ? (
                  <p role="alert" className="mt-3 text-sm text-destructive">
                    {t('rea.agentsLoadError')} {errorMessage(agents.error)}
                  </p>
                ) : (
                  <table className="mt-3 w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs text-muted-foreground">
                        <th className="py-1 font-medium">{t('rea.columnAgent')}</th>
                        <th className="py-1 font-medium">{t('rea.columnStatus')}</th>
                        <th className="py-1" />
                      </tr>
                    </thead>
                    <tbody>
                      {(agents.data ?? []).map((agent) => (
                        <tr key={agent.id} className="border-t">
                          <td className="py-2 font-medium">{agent.label}</td>
                          <td className="py-2">
                            <Badge variant={agent.connected ? 'default' : 'outline'}>
                              {agent.connected ? t('rea.connected') : t('rea.notConnected')}
                            </Badge>
                            {agent.detail ? (
                              <span className="ml-2 text-xs text-muted-foreground">{agent.detail}</span>
                            ) : null}
                          </td>
                          <td className="py-2 text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => connect.mutate(agent.id)}
                              disabled={connect.isPending && connect.variables === agent.id}
                            >
                              {connect.isPending && connect.variables === agent.id
                                ? <Loader2 className="size-3.5 animate-spin" />
                                : null}
                              {t('rea.connect')}
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            )}

            <section className="rounded-xl border p-4">
              <h2 className="text-sm font-semibold">{t('rea.mcpTitle')}</h2>
              <label className="mt-3 flex items-start gap-3">
                <Switch
                  checked={mcp.data?.enabled ?? false}
                  disabled={mcp.isLoading || setMcp.isPending}
                  onCheckedChange={(checked) => setMcp.mutate(checked)}
                  aria-label={t('rea.mcpToggle')}
                />
                <span className="text-sm">
                  {t('rea.mcpToggle')}
                  <span className="mt-1 block text-xs text-muted-foreground">{t('rea.mcpHelp')}</span>
                </span>
              </label>
              {!reaStatus.mcp.labcronMcpEnabled && (
                <p role="alert" className="mt-3 text-sm text-destructive">
                  <Link to="/keys" className="underline">{t('rea.mcpDisabled')}</Link>
                </p>
              )}
              {mcp.data?.enabled && (
                <p className="mt-3 text-xs text-muted-foreground">
                  {reaStatus.mcp.running ? (
                    <>{t('rea.mcpRunning')}: {t('rea.yes')} · {t('rea.mcpTools')}: {reaStatus.mcp.tools}</>
                  ) : t('rea.mcpOnDemand')}
                  {reaStatus.mcp.error ? <> · {t('rea.mcpError')}: {reaStatus.mcp.error}</> : null}
                </p>
              )}
            </section>

            <section className="rounded-xl border p-4">
              <h2 className="text-sm font-semibold">{t('rea.analyzeTitle')}</h2>
              <form onSubmit={onAnalyze} className="mt-3 flex flex-col gap-2 sm:flex-row">
                <Input
                  value={path}
                  onChange={(event) => setPath(event.target.value)}
                  placeholder={t('rea.analyzePlaceholder')}
                  aria-label={t('rea.analyzePath')}
                  className="flex-1"
                />
                <Button type="submit" disabled={!available || !path.trim() || analyze.isPending}>
                  {analyze.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                  {analyze.isPending ? t('rea.analyzing') : t('rea.analyze')}
                </Button>
              </form>
              {!available && (
                <p className="mt-2 text-xs text-muted-foreground">{t('rea.notAvailable')}</p>
              )}
              {analysisError && (
                <p role="alert" className="mt-2 text-sm text-destructive">{analysisError}</p>
              )}
              {analysis && (
                <div className="mt-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-xs text-muted-foreground">
                      {t('rea.analyzeDuration', { ms: analysis.durationMs })}
                    </span>
                    <Button size="sm" variant="outline" onClick={downloadJson}>
                      <Download className="size-3.5" />
                      {t('rea.downloadJson')}
                    </Button>
                  </div>
                  {analysis.truncated && (
                    <p className="mt-2 text-sm text-amber-600 dark:text-amber-400">
                      {t('rea.analyzeTruncated')}
                    </p>
                  )}
                  <pre className="mt-2 max-h-96 overflow-auto rounded-lg bg-muted p-3 text-xs">
                    {JSON.stringify(analysis.result, null, 2)}
                  </pre>
                </div>
              )}
            </section>
          </div>
        )
      ) : null}
    </div>
  )
}
