import { useQuery } from '@tanstack/react-query'
import { Activity, Cpu, Gauge, Layers, MemoryStick, Thermometer, Zap } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'

export type MonitorStrata =
  | { encendido: false }
  | {
    encendido: true
    actualizado: number
    modelo: { nombre: string; contextoMax: number; backend: string | null }
    vivo: {
      estado: 'idle' | 'reading' | 'generating' | 'queued' | 'unloaded' | 'error'
      enCola: number
      promptLeido: number | null
      promptTotal: number | null
      generados: number | null
      maxTokens: number | null
      reusados: number | null
      segundos: number | null
      tokS: number | null
    }
    hardware: {
      gpu: string | null
      gpuUso: number | null
      vramUsadaMb: number | null
      vramTotalMb: number | null
      gpuTempC: number | null
      gpuW: number | null
      gpuWMax: number | null
      cpuUso: number | null
      ramUsadaMb: number | null
      ramTotalMb: number | null
    }
    historial: { tokS: number[]; gpuUso: number[] }
    peticiones: {
      id: string
      hora: number
      fin: string | null
      promptTokens: number
      reusados: number
      salida: number
      prefillTokS: number | null
      decodeTokS: number | null
      segundos: number
    }[]
    totales: { peticiones: number; promptTokens: number; salidaTokens: number }
  }

const missing = '—'
const columns = ['time', 'finish', 'prompt', 'reused', 'output', 'prefill', 'decode', 'duration']

function isProcessing(state: string) {
  return state === 'reading' || state === 'generating'
}

export function Sparkline({ values, label, className }: { values: number[]; label: string; className?: string }) {
  const min = Math.min(...values)
  const range = Math.max(...values) - min
  const points = range === 0
    ? (min === 0 ? '1,22 99,22' : '1,12 99,12')
    : values.map((value, index) => {
      const x = 1 + (index / (values.length - 1)) * 98
      const y = 22 - ((value - min) / range) * 20
      return `${x},${y}`
    }).join(' ')

  return (
    <svg role="img" aria-label={label} viewBox="0 0 100 24" className={cn('mt-2 h-6 w-full', className ?? 'text-primary')} preserveAspectRatio="none">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export default function StrataMonitor() {
  const { locale, t } = useI18n()
  const { data, error } = useQuery({
    queryKey: ['local-models', 'strata-monitor'],
    queryFn: ({ signal }) => apiFetch<MonitorStrata>('/api/local/strata/monitor', { signal }),
    retry: false,
    refetchInterval: ({ state }) => {
      if (state.status === 'error' || !state.data?.encendido) return 10_000
      const { estado } = state.data.vivo
      return isProcessing(estado) || estado === 'queued' ? 1_000 : 3_000
    },
  })

  if (error) return <p role="alert" className="text-sm text-destructive">{error.message}</p>
  if (!data) return <p role="status" className="text-sm text-muted-foreground">{t('monitor.loading')}</p>
  if (!data.encendido) {
    return (
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {t('monitor.off')}{' '}
        <Link to="/locales" className="font-medium text-primary underline underline-offset-4">{t('monitor.localModels')}</Link>.
      </p>
    )
  }

  const { vivo, modelo, hardware, historial, peticiones } = data
  const { estado } = vivo
  const processing = isProcessing(estado)
  const [completed, total] = estado === 'reading' ? [vivo.promptLeido, vivo.promptTotal] : [vivo.generados, vivo.maxTokens]
  const progress = completed !== null && total !== null && total > 0
    ? Math.round(Math.max(0, Math.min(1, completed / total)) * 100)
    : undefined
  const context = processing && vivo.promptTotal !== null && modelo.contextoMax > 0
    ? ((vivo.promptTotal + (vivo.generados ?? 0)) / modelo.contextoMax) * 100
    : null
  const stateLabel = t(`monitor.state.${estado}`, { count: vivo.enCola })

  function value(number: number | null, unit = '', decimals = 0) {
    if (number === null) return missing
    const formatted = number.toLocaleString(locale, { maximumFractionDigits: Math.max(1, decimals), minimumFractionDigits: decimals })
    return `${formatted}${unit}`
  }

  function pair(used: number | null, capacity: number | null, unit: string, divisor = 1, decimals = 0) {
    if (used === null && capacity === null) return missing
    return `${value(used === null ? null : used / divisor, '', decimals)} / ${value(capacity === null ? null : capacity / divisor, '', decimals)}${unit}`
  }

  const metrics = [
    { key: 'speed', icon: Gauge, text: value(vivo.tokS, ' t/s'), history: historial.tokS },
    { key: 'gpu', icon: Activity, text: value(hardware.gpuUso, '%'), history: historial.gpuUso },
    { key: 'vram', icon: MemoryStick, text: pair(hardware.vramUsadaMb, hardware.vramTotalMb, ' GB', 1024, 1) },
    { key: 'temperature', icon: Thermometer, text: value(hardware.gpuTempC, ' °C') },
    { key: 'power', icon: Zap, text: pair(hardware.gpuW, hardware.gpuWMax, ' W') },
    { key: 'cpu', icon: Cpu, text: value(hardware.cpuUso, '%') },
    { key: 'ram', icon: MemoryStick, text: pair(hardware.ramUsadaMb, hardware.ramTotalMb, ' GB', 1024, 1) },
    { key: 'context', icon: Layers, text: value(context, '%') },
  ]

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-wrap items-center gap-2">
          <CardTitle>{t('monitor.status')}</CardTitle>
          <div aria-live="polite">
            <Badge variant={estado === 'error' || estado === 'unloaded' ? 'destructive' : processing ? 'default' : 'secondary'}>
              {stateLabel}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {processing && (
            <div className="flex items-center gap-3">
              <progress role="progressbar" aria-label={stateLabel} max={100} value={progress} className="h-2 w-full max-w-64 accent-primary" />
              <span className="text-xs tabular-nums text-muted-foreground">{value(progress ?? null, '%')}</span>
            </div>
          )}
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span className="break-all font-medium text-foreground">{modelo.nombre}</span>
            <span className="tabular-nums">{value(vivo.segundos, ' s')}</span>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {metrics.map(({ key, icon: Icon, text, history }) => (
          <Card key={key} size="sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-muted-foreground">
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                {t(`monitor.${key}`)}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-lg font-semibold tabular-nums">{text}</p>
              {history && history.length > 0 && <Sparkline values={history} label={t(`monitor.history.${key}`)} />}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <h2 className="text-base font-medium">{t('monitor.recent')}</h2>
        </CardHeader>
        <CardContent>
          {peticiones.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('monitor.empty')}</p>
          ) : (
            <Table aria-label={t('monitor.recent')} className="tabular-nums">
              <TableHeader>
                <TableRow>
                  {columns.map(column => <TableHead key={column} scope="col">{t(`monitor.columns.${column}`)}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {peticiones.map(request => (
                  <TableRow key={request.id}>
                    <TableCell>{new Date(request.hora).toLocaleTimeString(locale)}</TableCell>
                    <TableCell>{request.fin ?? missing}</TableCell>
                    <TableCell>{value(request.promptTokens)}</TableCell>
                    <TableCell>{value(request.reusados)}</TableCell>
                    <TableCell>{value(request.salida)}</TableCell>
                    <TableCell>{value(request.prefillTokS)}</TableCell>
                    <TableCell>{value(request.decodeTokS)}</TableCell>
                    <TableCell>{value(request.segundos)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
