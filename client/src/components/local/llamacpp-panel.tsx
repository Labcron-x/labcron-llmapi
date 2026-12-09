import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'

type EstadoLocal = {
  servidor: { estado: 'apagado' | 'arrancando' | 'encendido' | 'error'; error: string | null }
  ajustes: { enRouter?: boolean }
  motor: { instalado: boolean }
}
type EstadoModelo = 'no' | 'descargando' | 'incompleto' | 'descargado' | 'cargado' | 'error'
type ModeloCatalogo = { id: string; nombre: string; tamanoMb: number; encaja: 'si' | 'justo' | 'no'; estado: EstadoModelo }
type ModeloInstalado = { id: string; estado: EstadoModelo }
type Opcion = { id: string; nombre: string; tamanoMb: number | null; encaja: 'si' | 'justo' | 'no' | null; instalado: boolean }

const estadoKey = ['local-models', 'estado'] as const
const catalogoKey = ['local-models', 'catalogo'] as const
const modelosKey = ['local-models', 'modelos'] as const
const ELEGIDO = 'labcron.llamacpp.modelo'

const fitColors = {
  si: 'bg-green-500/15 text-green-700 dark:text-green-300',
  justo: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  no: 'bg-red-500/15 text-red-700 dark:text-red-300',
}

const instalado = (estado: EstadoModelo) => estado === 'descargado' || estado === 'cargado'

function leerElegido(): string | null {
  try { return localStorage.getItem(ELEGIDO) } catch { return null }
}
function guardarElegido(id: string) {
  try { localStorage.setItem(ELEGIDO, id) } catch { /* sin almacenamiento: solo dura esta visita */ }
}

// Pestaña llama.cpp de «Modelo local» en Arranque: los modelos recomendados (instalados o no) y los instalados aparte.
// Encender sirve todos los instalados (llama.cpp en modo router) y el servidor apaga Strata antes. Descargar y
// configurar se hace en Modelos locales (/locales).
export default function LlamaCppPanel({ puedeGestionar }: { puedeGestionar: boolean }) {
  const { locale, t } = useI18n()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [elegido, setElegido] = useState<string | null>(leerElegido)

  const estado = useQuery({ queryKey: estadoKey, queryFn: () => apiFetch<EstadoLocal>('/api/local/estado'), refetchInterval: 15000 })
  const catalogo = useQuery({ queryKey: catalogoKey, queryFn: () => apiFetch<{ modelos: ModeloCatalogo[] }>('/api/local/catalogo') })
  const modelos = useQuery({ queryKey: modelosKey, queryFn: () => apiFetch<{ modelos: ModeloInstalado[] }>('/api/local/modelos'), refetchInterval: 15000 })

  const refrescar = () => {
    void queryClient.invalidateQueries({ queryKey: ['local-models'] })
  }
  const base = { meta: { silenceToast: true }, onError: (error: Error) => toast.error(error.message), onSuccess: refrescar }
  const encender = useMutation({ ...base, mutationFn: () => apiFetch('/api/local/servidor/encender', { method: 'POST' }) })
  const apagar = useMutation({ ...base, mutationFn: () => apiFetch('/api/local/servidor/apagar', { method: 'POST' }) })
  const ajustes = useMutation({
    ...base,
    mutationFn: (enRouter: boolean) => apiFetch('/api/local/ajustes', { method: 'PUT', body: JSON.stringify({ enRouter }) }),
  })

  const local = estado.data
  if (!local) return <p className="text-sm text-muted-foreground">{t('localModels.loading')}</p>

  const decimal = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const delCatalogo = catalogo.data?.modelos ?? []
  const enCatalogo = new Set(delCatalogo.map(m => m.id.toLowerCase()))
  const opciones: Opcion[] = [
    ...delCatalogo.map(m => ({ id: m.id, nombre: m.nombre, tamanoMb: m.tamanoMb, encaja: m.encaja, instalado: instalado(m.estado) })),
    ...(modelos.data?.modelos ?? [])
      .filter(m => instalado(m.estado) && !enCatalogo.has(m.id.toLowerCase()))
      .map(m => ({ id: m.id, nombre: m.id, tamanoMb: null, encaja: null, instalado: true })),
  ]
  // Recomendado: el más grande que cabe con holgura (el catálogo va de chico a grande).
  const recomendado = [...delCatalogo].reverse().find(m => m.encaja === 'si')?.id ?? null
  const seleccionado = opciones.find(o => o.id === elegido)
    ?? opciones.find(o => o.instalado) ?? opciones.find(o => o.id === recomendado) ?? opciones[0]

  const encendido = local.servidor.estado === 'encendido'
  const arrancando = local.servidor.estado === 'arrancando'
  const ocupado = encender.isPending || apagar.isPending || ajustes.isPending
  const gb = (mb: number) => `${decimal.format(mb / 1024)} GB`

  function elegir(id: string) {
    setElegido(id)
    guardarElegido(id)
  }

  function etiqueta(o: Opcion) {
    return [o.nombre, o.tamanoMb === null ? null : gb(o.tamanoMb), o.encaja && t(`localModels.fit.${o.encaja}`),
      t(o.instalado ? 'modeloLocal.installed' : 'modeloLocal.notInstalled')].filter(Boolean).join(' · ')
  }

  function botonPrincipal() {
    if (!local!.motor.instalado) {
      return <Button onClick={() => navigate('/locales')}>{t('modeloLocal.configureLlama')}</Button>
    }
    if (encendido) {
      return (
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{t('modeloLocal.on')}</Badge>
          <Button disabled={!puedeGestionar || ocupado} onClick={() => apagar.mutate()}>{t('modeloLocal.stop')}</Button>
        </div>
      )
    }
    if (arrancando) return <Button disabled>{t('localModels.strata.loading')}</Button>
    if (seleccionado && !seleccionado.instalado) {
      return <Button onClick={() => navigate('/locales#recomendados')}>{t('modeloLocal.download')}</Button>
    }
    return (
      <Button disabled={!puedeGestionar || ocupado || !seleccionado} onClick={() => encender.mutate()}>
        {t('modeloLocal.start')}
      </Button>
    )
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t('modeloLocal.llamaTitle', { nombre: seleccionado?.nombre ?? '—' })}</p>

      {opciones.length > 0 ? (
        <div className="relative rounded-lg border p-2 text-sm focus-within:ring-2 focus-within:ring-ring">
          <span className="flex flex-wrap items-center gap-2 pr-6">
            <span className="font-medium">{seleccionado?.nombre}</span>
            {seleccionado?.tamanoMb != null && <span className="text-muted-foreground">{gb(seleccionado.tamanoMb)}</span>}
            {seleccionado?.encaja && (
              <Badge variant="outline" className={fitColors[seleccionado.encaja]}>{t(`localModels.fit.${seleccionado.encaja}`)}</Badge>
            )}
            {seleccionado && (
              <Badge variant="outline">{t(seleccionado.instalado ? 'modeloLocal.installed' : 'modeloLocal.notInstalled')}</Badge>
            )}
            {seleccionado?.id === recomendado && <Badge variant="secondary">{t('localModels.strata.recommendedBadge')}</Badge>}
          </span>
          <ChevronDown className="pointer-events-none absolute right-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          {/* Select nativo e invisible encima de la caja, como el de tamaños de Strata. */}
          <select
            aria-label={t('modeloLocal.chooseLlamaModel')}
            value={seleccionado?.id ?? ''}
            onChange={(event) => elegir(event.target.value)}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          >
            {opciones.map(o => <option key={o.id} value={o.id}>{etiqueta(o)}</option>)}
          </select>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('modeloLocal.noLocalModels')}</p>
      )}

      {encendido && <p className="text-xs text-muted-foreground">{t('modeloLocal.llamaServesAll')}</p>}
      {local.servidor.estado === 'error' && local.servidor.error && (
        <p role="alert" className="text-sm text-destructive">{local.servidor.error}</p>
      )}

      {botonPrincipal()}

      <div className="flex items-center gap-3">
        <Switch
          checked={local.ajustes.enRouter !== false}
          disabled={!puedeGestionar || ocupado}
          onCheckedChange={(valor) => ajustes.mutate(valor)}
          aria-label={t('modeloLocal.useInRouter')}
        />
        <span className="text-sm">{t('modeloLocal.useInRouter')}</span>
      </div>
      <p className="text-xs text-muted-foreground">{t('modeloLocal.llamaRouterHint')}</p>
    </div>
  )
}
