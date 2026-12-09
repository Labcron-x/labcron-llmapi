import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogClose, DialogPopup, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import type { EstadoStrata as EstadoStrataBase } from '@/pages/LocalModelsPage'

type RazonamientoStrata = 'off' | 'low' | 'high'

export type EstadoStrata = EstadoStrataBase & {
  modelo: { descargado: boolean }
  ajustes: { razonamiento: RazonamientoStrata }
  listos: { modelo: string; nombre: string; paquete: string; encaja: 'si' | 'justo' | 'no' }[]
}

type EstadoLocal = {
  servidor: { estado: 'apagado' | 'arrancando' | 'encendido' | 'error'; error: string | null; puerto: number }
  ajustes: { enRouter: boolean; autoArranque: boolean; contexto: number }
  motor: { instalado: boolean }
  puedeGestionar: boolean
}

type ModeloLocal = {
  id: string
  estado: 'no' | 'descargando' | 'incompleto' | 'descargado' | 'cargado' | 'error'
  progreso: number | null
  vision: boolean
  error: string | null
}

const strataKey = ['local-models', 'strata'] as const
const estadoKey = ['local-models', 'estado'] as const
const modelosKey = ['local-models', 'modelos'] as const

const fitColors = {
  si: 'bg-green-500/15 text-green-700 dark:text-green-300',
  justo: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  no: 'bg-red-500/15 text-red-700 dark:text-red-300',
}

// Tarjeta de Arranque: enciende un modelo ya listo de Strata o de llama.cpp, uno a la vez. Lo que falte
// configurar (instalar, descargar, carpeta) se hace en Modelos locales (/locales).
export default function ModeloLocalCard({ puedeGestionar }: { puedeGestionar: boolean }) {
  const { locale, t } = useI18n()
  const queryClient = useQueryClient()
  const [abierto, setAbierto] = useState(false)

  const strata = useQuery({
    queryKey: strataKey,
    queryFn: () => apiFetch<EstadoStrata>('/api/local/strata'),
    refetchInterval: (query) => {
      const data = query.state.data
      const active = Boolean(data?.tarea) || data?.servidor?.estado === 'arrancando'
      return active ? 2000 : 15000
    },
  })
  const estado = useQuery({
    queryKey: estadoKey,
    queryFn: () => apiFetch<EstadoLocal>('/api/local/estado'),
    refetchInterval: 15000,
  })
  const modelos = useQuery({
    queryKey: modelosKey,
    queryFn: () => apiFetch<{ modelos: ModeloLocal[] }>('/api/local/modelos'),
    refetchInterval: 15000,
  })

  const refrescar = () => {
    void queryClient.invalidateQueries({ queryKey: strataKey })
    void queryClient.invalidateQueries({ queryKey: estadoKey })
    void queryClient.invalidateQueries({ queryKey: modelosKey })
  }
  const base = {
    meta: { silenceToast: true },
    onError: (error: Error) => toast.error(error.message),
  }
  const apagarStrata = useMutation({
    ...base,
    mutationFn: () => apiFetch('/api/local/strata/apagar', { method: 'POST' }),
    onSuccess: refrescar,
  })
  const apagarLocal = useMutation({
    ...base,
    mutationFn: () => apiFetch('/api/local/servidor/apagar', { method: 'POST' }),
    onSuccess: refrescar,
  })
  const setStrata = useMutation({
    ...base,
    mutationFn: (payload: { enRouter?: boolean; razonamiento?: RazonamientoStrata }) =>
      apiFetch('/api/local/strata/ajustes', { method: 'PUT', body: JSON.stringify(payload) }),
    onSuccess: refrescar,
  })
  const setLocal = useMutation({
    ...base,
    mutationFn: (payload: { enRouter?: boolean }) =>
      apiFetch('/api/local/ajustes', { method: 'PUT', body: JSON.stringify(payload) }),
    onSuccess: refrescar,
  })
  const encenderStrata = useMutation({
    ...base,
    mutationFn: async ({ modelo, paquete }: { modelo: string; paquete: string }) => {
      await apiFetch('/api/local/strata/ajustes', { method: 'PUT', body: JSON.stringify({ modelo, paquete }) })
      await apiFetch('/api/local/strata/encender', { method: 'POST' })
    },
    onSuccess: () => { setAbierto(false); refrescar() },
  })
  const encenderLocal = useMutation({
    ...base,
    mutationFn: () => apiFetch('/api/local/servidor/encender', { method: 'POST' }),
    onSuccess: () => { setAbierto(false); refrescar() },
  })

  const data = strata.data
  const local = estado.data
  const strataActivo = data?.servidor.estado === 'arrancando' || data?.servidor.estado === 'encendido'
  const localEncendido = local?.servidor.estado === 'encendido'
  const usarStrata = strataActivo || !localEncendido
  const ocupado = apagarStrata.isPending || apagarLocal.isPending || setStrata.isPending
    || setLocal.isPending || encenderStrata.isPending || encenderLocal.isPending

  const familiaStrata = data?.modelo.familia ?? data?.ajustes.modelo
  const paqueteStrata = data?.modelo.paquete
  const nombreModelo = data?.modelos?.find(m => m.id === familiaStrata)?.nombre ?? familiaStrata ?? ''
  const nombrePaquete = data?.paquetes.find(p => p.id === paqueteStrata)?.nombre ?? paqueteStrata ?? ''

  const pequenos = (modelos.data?.modelos ?? []).filter(m => m.estado === 'descargado' || m.estado === 'cargado')

  let linea: string
  if (strataActivo) linea = t('modeloLocal.strataStatus', { nombre: nombreModelo, paquete: nombrePaquete })
  else if (localEncendido) linea = t('modeloLocal.localStatus', { count: pequenos.length })
  else linea = t('modeloLocal.none')

  const switchMarcado = usarStrata ? data?.ajustes.enRouter === true : local?.ajustes.enRouter === true
  const alternarRouter = (valor: boolean) => {
    if (usarStrata) setStrata.mutate({ enRouter: valor })
    else setLocal.mutate({ enRouter: valor })
  }

  function descargaBarra() {
    if (!data || data.servidor.estado !== 'arrancando') return null
    const descarga = data.descarga
    const decimal = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    const descargando = descarga !== null && descarga.descargadosGb < descarga.totalGb
    const text = descargando
      ? t('localModels.strata.downloading', { descargados: decimal.format(descarga.descargadosGb), total: decimal.format(descarga.totalGb) })
      : t(data.modelo.descargado ? 'localModels.strata.loading' : 'localModels.strata.preparing')
    return (
      <div className="flex flex-wrap items-center gap-2">
        {descargando ? (
          <progress aria-label={text} value={descarga.descargadosGb} max={descarga.totalGb} className="h-2 w-full max-w-64 accent-primary" />
        ) : (
          <div role="progressbar" aria-label={text} aria-valuetext={text} className="h-2 w-full max-w-64 overflow-hidden rounded-full bg-muted">
            <div className="h-full w-1/3 translate-x-[300%] rounded-full bg-primary animate-[enter_1.5s_linear_infinite] [--tw-enter-translate-x:-400%] motion-reduce:translate-x-full motion-reduce:animate-none" />
          </div>
        )}
        <span className="text-sm text-muted-foreground">{text}</span>
      </div>
    )
  }

  function razonamiento() {
    return (
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{t('localModels.strata.reasoningTitle')}</span>
        <select
          value={data?.ajustes.razonamiento ?? 'low'}
          disabled={!puedeGestionar || setStrata.isPending}
          onChange={(event) => setStrata.mutate({ razonamiento: event.target.value as RazonamientoStrata })}
          className="h-9 rounded-md border bg-background px-2 text-sm"
        >
          <option value="off">{t('localModels.strata.reasoningOff')}</option>
          <option value="low">{t('localModels.strata.reasoningLow')}</option>
          <option value="high">{t('localModels.strata.reasoningHigh')}</option>
        </select>
      </label>
    )
  }

  function filaStrata(item: { modelo: string; nombre: string; paquete: string; encaja: 'si' | 'justo' | 'no' }) {
    const encendido = strataActivo && item.modelo === familiaStrata && item.paquete === paqueteStrata
    return (
      <li key={`${item.modelo}:${item.paquete}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-sm">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{item.nombre}</span>
          <span className="text-muted-foreground">{item.paquete}</span>
          <Badge variant="outline" className={fitColors[item.encaja]}>{t(`localModels.fit.${item.encaja}`)}</Badge>
        </span>
        {encendido ? (
          <span className="text-sm text-muted-foreground">{t('modeloLocal.on')}</span>
        ) : (
          <Button size="sm" disabled={!puedeGestionar || ocupado} onClick={() => encenderStrata.mutate({ modelo: item.modelo, paquete: item.paquete })}>
            {t('modeloLocal.start')}
          </Button>
        )}
      </li>
    )
  }

  function filaPequeno(modelo: ModeloLocal) {
    return (
      <li key={modelo.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-sm">
        <span className="min-w-0 break-all font-mono text-xs">{modelo.id}</span>
        {localEncendido ? (
          <span className="text-sm text-muted-foreground">{t('modeloLocal.on')}</span>
        ) : (
          <Button size="sm" disabled={!puedeGestionar || ocupado} onClick={() => encenderLocal.mutate()}>
            {t('modeloLocal.start')}
          </Button>
        )}
      </li>
    )
  }

  const listos = data?.listos ?? []
  const motorInstalado = local?.motor.instalado === true

  // Sin datos de ningún motor (cargando o sin respuesta): solo el título y un aviso, sin botones ni interruptor.
  if (!data && !local) {
    return (
      <Card className="rounded-3xl">
        <CardHeader><CardTitle role="heading" aria-level={2}>{t('modeloLocal.title')}</CardTitle></CardHeader>
        <CardContent><p className="text-sm text-muted-foreground">{t('localModels.loading')}</p></CardContent>
      </Card>
    )
  }

  return (
    <Card className="rounded-3xl">
      <CardHeader><CardTitle role="heading" aria-level={2}>{t('modeloLocal.title')}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{linea}</p>

        {descargaBarra()}

        {strataActivo && razonamiento()}

        <div className="flex flex-wrap items-center gap-2">
          {(strataActivo || localEncendido) && (
            <Button
              variant="outline"
              disabled={!puedeGestionar || ocupado}
              onClick={() => (strataActivo ? apagarStrata.mutate() : apagarLocal.mutate())}
            >
              {t('modeloLocal.stop')}
            </Button>
          )}
          <Button disabled={!puedeGestionar || ocupado} onClick={() => setAbierto(true)}>
            {t('modeloLocal.change')}
          </Button>
        </div>

        <div className="flex items-center gap-3">
          <Switch
            checked={switchMarcado}
            disabled={!puedeGestionar || ocupado}
            onCheckedChange={alternarRouter}
            aria-label={t('modeloLocal.useInRouter')}
          />
          <span className="text-sm">{t('modeloLocal.useInRouter')}</span>
        </div>

        <Dialog open={abierto} onOpenChange={setAbierto}>
          <DialogPopup maxWidth="max-w-2xl" className="space-y-4 p-5">
            <div className="flex items-start justify-between gap-4">
              <DialogTitle>{t('modeloLocal.modalTitle')}</DialogTitle>
              <DialogClose aria-label={t('modeloLocal.close')} className="-me-1 rounded-lg p-1 text-muted-foreground hover:text-foreground">
                <X className="size-4" />
              </DialogClose>
            </div>

            <section className="space-y-2">
              <h3 className="text-sm font-medium">{t('modeloLocal.strataSection')}</h3>
              {!data?.instalado || listos.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('modeloLocal.noStrataModels')}</p>
              ) : (
                <ul className="space-y-2">{listos.map(filaStrata)}</ul>
              )}
            </section>

            <section className="space-y-2">
              <h3 className="text-sm font-medium">{t('modeloLocal.localSection')}</h3>
              {!motorInstalado || pequenos.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('modeloLocal.noLocalModels')}</p>
              ) : (
                <ul className="space-y-2">{pequenos.map(filaPequeno)}</ul>
              )}
            </section>

            <p className="text-xs text-muted-foreground">{t('modeloLocal.oneAtATime')}</p>

            <Link to="/locales" onClick={() => setAbierto(false)} className="text-sm font-medium text-primary underline underline-offset-4">
              {t('modeloLocal.moreModels')}
            </Link>
          </DialogPopup>
        </Dialog>
      </CardContent>
    </Card>
  )
}
