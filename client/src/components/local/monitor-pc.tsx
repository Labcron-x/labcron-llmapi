// Monitor de la PC en Arranque: siempre encendido (GPU, VRAM, temperatura, potencia, CPU y RAM). Velocidad se llena
// con tráfico; «Salud IA Sin API» cuenta los modelos activos y su modal lanza la prueba; «Peticiones Recientes» abre las últimas 10.
// Prueba de disponibilidad que Arranque lanza sola una vez por carga del panel (luego sigue la automática del servidor).
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity, Cpu, Gauge, Heart, ListChecks, MemoryStick, Thermometer, X, Zap } from 'lucide-react'
import EgressAvailability, { type EgressData } from '@/components/egress-availability'
import { Dialog, DialogClose, DialogPopup, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Sparkline } from '@/components/local/strata-monitor'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'

type Peticion = {
  id: string; hora: number; fin: string | null; promptTokens: number; reusados: number; salida: number
  prefillTokS: number | null; decodeTokS: number | null; segundos: number
}
export type MonitorPcDatos = {
  hardware: {
    gpu: string | null; gpuUso: number | null; vramUsadaMb: number | null; vramTotalMb: number | null
    gpuTempC: number | null; gpuW: number | null; gpuWMax: number | null
    cpuUso: number | null; ramUsadaMb: number | null; ramTotalMb: number
  }
  historial: { gpuUso: number[]; tokS: number[]; routerTokS: number[]; llamacppTokS: number[] }
  router: { tokS: number | null }
  strata: { encendido: boolean; tokS: number | null; contexto: number | null }
  llamacpp: { encendido: boolean; tokS: number | null }
  peticiones: Peticion[]
}

const falta = '—'
const columnas = ['time', 'finish', 'prompt', 'reused', 'output', 'prefill', 'decode', 'duration']
const tarjeta = 'flex min-h-28 flex-col rounded-3xl border bg-card p-3 text-left'

let pruebaInicialHecha = false
// eslint-disable-next-line react-refresh/only-export-components -- solo para pruebas
export function reiniciarPruebaInicial() { pruebaInicialHecha = false }

export default function MonitorPc() {
  const { locale, t } = useI18n()
  const [abierto, setAbierto] = useState(false)
  const [saludAbierta, setSaludAbierta] = useState(false)
  const { data } = useQuery({
    queryKey: ['local-models', 'monitor-pc'],
    queryFn: ({ signal }) => apiFetch<MonitorPcDatos>('/api/local/pc', { signal }),
    refetchInterval: 3000,
    retry: false,
  })
  const { data: egressData } = useQuery<EgressData>({
    queryKey: ['egress'],
    queryFn: ({ signal }) => apiFetch('/api/health/egress', { signal }),
    refetchInterval: 60_000,
    retry: false,
  })
  const queryClient = useQueryClient()

  useEffect(() => {
    if (pruebaInicialHecha) return
    const id = setTimeout(() => {
      pruebaInicialHecha = true
      apiFetch<EgressData>('/api/health/egress/probe', { method: 'POST' })
        .then(fresh => queryClient.setQueryData(['egress'], fresh))
        .catch(() => {})
    }, 5000)
    return () => clearTimeout(id)
  }, [queryClient])

  function valor(n: number | null | undefined, unidad = '', decimales = 0) {
    if (n === null || n === undefined) return falta
    return `${n.toLocaleString(locale, { maximumFractionDigits: Math.max(1, decimales), minimumFractionDigits: decimales })}${unidad}`
  }
  function par(usado: number | null | undefined, total: number | null | undefined, unidad: string, divisor = 1, decimales = 0) {
    if ((usado ?? null) === null && (total ?? null) === null) return falta
    const div = (n: number | null | undefined) => (n === null || n === undefined ? null : n / divisor)
    return `${valor(div(usado), '', decimales)} / ${valor(div(total), '', decimales)}${unidad}`
  }

  const hw = data?.hardware
  const routerTokS = data?.historial.routerTokS ?? []
  const strataTokS = data?.historial.tokS ?? []
  const llamacppTokS = data?.historial.llamacppTokS ?? []
  const velocidades = [
    { nombre: 'Router', tokS: data?.router.tokS, historial: routerTokS, color: 'text-sky-500', clase: 'col-span-2' },
    { nombre: 'Strata', tokS: data?.strata.tokS, historial: strataTokS, color: 'text-orange-500', clase: '' },
    { nombre: 'llama.cpp', tokS: data?.llamacpp.tokS, historial: llamacppTokS, color: 'text-emerald-500', clase: '' },
  ]
  const metricas = [
    { key: 'gpu', icon: Activity, texto: valor(hw?.gpuUso, '%'), historial: data?.historial.gpuUso, color: 'text-green-500' },
    { key: 'vram', icon: MemoryStick, texto: par(hw?.vramUsadaMb, hw?.vramTotalMb, ' GB', 1024, 1) },
    { key: 'temperature', icon: Thermometer, texto: valor(hw?.gpuTempC, ' °C') },
    { key: 'power', icon: Zap, texto: par(hw?.gpuW, hw?.gpuWMax, ' W', 1, 1) },
    { key: 'cpu', icon: Cpu, texto: valor(hw?.cpuUso, '%', 1) },
    { key: 'ram', icon: MemoryStick, texto: par(hw?.ramUsadaMb, hw?.ramTotalMb, ' GB', 1024, 1) },
  ]
  // Modelos distintos (un modelo con varias keys cuenta una vez) que siguen en el enrutado: disponibles y limitados.
  const activos = egressData
    ? new Set(egressData.verdicts
      .filter(v => !v.stale && (v.verdict === 'available' || v.verdict === 'throttled'))
      .map(v => `${v.platform}/${v.modelId}`)).size
    : falta
  const peticiones = data?.peticiones ?? []

  return (
    <section aria-label={t('nav.monitor')} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {/* Velocidad ocupa 2×2 (GPU y VRAM quedan apiladas a su derecha); en móvil, el ancho completo. */}
      <div className={`${tarjeta} col-span-2 sm:row-span-2`}>
        <span className="flex min-w-0 items-center gap-1 text-[11px] leading-tight text-muted-foreground">
          <Gauge aria-hidden className="size-3.5 shrink-0" />{t('monitor.speed')}
        </span>
        {/* Router arriba a lo ancho; debajo, Strata | llama.cpp en dos columnas (solo uno corre a la vez). */}
        <dl className="mt-3 grid flex-1 grid-cols-2 content-between gap-4 tabular-nums">
          {velocidades.map(({ nombre, tokS, historial, color, clase }) => (
            <div key={nombre} className={clase}>
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-base font-medium">{nombre}</dt>
                <dd className="whitespace-nowrap text-xs text-muted-foreground">{data ? valor(tokS ?? 0, ' t/s') : falta}</dd>
              </div>
              <Sparkline values={historial.length > 1 ? historial : [0, 0]} label={`${nombre} · ${t('monitor.history.speed')}`} className={`mt-3 h-12 ${color}`} />
            </div>
          ))}
        </dl>
      </div>
      {metricas.map(({ key, icon: Icon, texto, historial, color }) => (
        <div key={key} className={tarjeta}>
          <span className="flex min-w-0 items-center gap-1 text-[11px] leading-tight text-muted-foreground">
            <Icon aria-hidden className="size-3.5 shrink-0" />{t(`monitor.${key}`)}
          </span>
          <span className="mt-3 text-lg font-semibold tabular-nums">{texto}</span>
          {historial && historial.length > 1 && <Sparkline values={historial} label={t(`monitor.history.${key}`)} className={`mt-auto h-8 pt-1 ${color}`} />}
        </div>
      ))}
      <button type="button" onClick={() => setSaludAbierta(true)} className={`${tarjeta} cursor-pointer transition-colors hover:bg-muted`}>
        <span className="flex min-w-0 items-center gap-1 text-[11px] leading-tight text-muted-foreground">
          <Heart aria-hidden className="size-3.5 shrink-0" />{t('monitor.aiHealth')}
        </span>
        <span className="mt-3 text-lg font-semibold tabular-nums">{activos}</span>
      </button>
      <button type="button" onClick={() => setAbierto(true)} className={`${tarjeta} cursor-pointer transition-colors hover:bg-muted`}>
        <span className="flex min-w-0 items-center gap-1 text-[11px] leading-tight text-muted-foreground">
          <ListChecks aria-hidden className="size-3.5 shrink-0" />{t('monitor.recent')}
        </span>
        <span className="mt-3 text-lg font-semibold tabular-nums">{peticiones.length}</span>
      </button>

      <Dialog open={saludAbierta} onOpenChange={setSaludAbierta}>
        <DialogPopup maxWidth="max-w-4xl" className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-4">
            <DialogTitle>{t('monitor.aiHealth')}</DialogTitle>
            <DialogClose aria-label={t('monitor.close')} className="-me-1 rounded-lg p-1 text-muted-foreground hover:text-foreground">
              <X className="size-4" />
            </DialogClose>
          </div>
          {saludAbierta && <EgressAvailability autoProbe />}
        </DialogPopup>
      </Dialog>

      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogPopup maxWidth="max-w-4xl" className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-4">
            <DialogTitle>{t('monitor.recent')}</DialogTitle>
            <DialogClose aria-label={t('monitor.close')} className="-me-1 rounded-lg p-1 text-muted-foreground hover:text-foreground">
              <X className="size-4" />
            </DialogClose>
          </div>
          {peticiones.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('monitor.empty')}</p>
          ) : (
            <Table aria-label={t('monitor.recent')} className="tabular-nums">
              <TableHeader>
                <TableRow>
                  {columnas.map(c => <TableHead key={c} scope="col">{t(`monitor.columns.${c}`)}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {peticiones.map(p => (
                  <TableRow key={p.id}>
                    <TableCell>{new Date(p.hora).toLocaleTimeString(locale)}</TableCell>
                    <TableCell>{p.fin ?? falta}</TableCell>
                    <TableCell>{valor(p.promptTokens)}</TableCell>
                    <TableCell>{valor(p.reusados)}</TableCell>
                    <TableCell>{valor(p.salida)}</TableCell>
                    <TableCell>{valor(p.prefillTokS)}</TableCell>
                    <TableCell>{valor(p.decodeTokS)}</TableCell>
                    <TableCell>{valor(p.segundos)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </DialogPopup>
      </Dialog>
    </section>
  )
}
