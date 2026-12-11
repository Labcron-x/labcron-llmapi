import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronDown } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'

type RazonamientoLocal = 'low' | 'medium' | 'high'
type EstadoLocal = {
  servidor: { estado: 'apagado' | 'arrancando' | 'encendido' | 'error'; error: string | null }
  ajustes: { enRouter?: boolean; modelo?: string | null; razonamiento?: RazonamientoLocal }
  motor: { instalado: boolean; configurado?: boolean }
}
type EstadoModelo = 'no' | 'descargando' | 'incompleto' | 'descargado' | 'cargado' | 'error'
type ModeloCatalogo = {
  id: string; nombre: string; tamanoMb: number; ramMinMb: number; encaja: 'si' | 'justo' | 'no'; estado: EstadoModelo
  destacado?: boolean; paraTuPc?: boolean; version?: string
}
type ModeloInstalado = { id: string; estado: EstadoModelo }
type Opcion = { id: string; nombre: string; version: string | null; tamanoMb: number | null; encaja: 'si' | 'justo' | 'no' | null; instalado: boolean }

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
const version = (id: string) => (id.includes(':') ? id.slice(id.indexOf(':') + 1) : null)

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
  const [elegido, setElegido] = useState<string | null>(null)
  const [abierta, setAbierta] = useState(false)
  const caja = useRef<HTMLDivElement>(null)

  // La lista se cierra al hacer clic fuera o con Escape.
  useEffect(() => {
    if (!abierta) return
    const fuera = (event: MouseEvent) => { if (!caja.current?.contains(event.target as Node)) setAbierta(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setAbierta(false) }
    document.addEventListener('mousedown', fuera)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('mousedown', fuera)
      document.removeEventListener('keydown', escape)
    }
  }, [abierta])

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
    mutationFn: (cambios: { enRouter?: boolean; modelo?: string; razonamiento?: RazonamientoLocal }) =>
      apiFetch('/api/local/ajustes', { method: 'PUT', body: JSON.stringify(cambios) }),
  })
  const { mutate: guardarAjustes } = ajustes
  const migrado = useRef(false)
  const modeloServidor = estado.data?.ajustes.modelo
  const hayEstado = Boolean(estado.data)
  // El elegido se deriva: preferencia de esta visita, luego el servidor y, por último, lo viejo de localStorage.
  const elegidoActual = elegido ?? modeloServidor ?? leerElegido()

  // Al cargar migra una sola vez a localStorage; no sincroniza estado.
  useEffect(() => {
    if (!hayEstado || migrado.current) return
    migrado.current = true
    if (modeloServidor) return
    const guardado = leerElegido()
    if (guardado) guardarAjustes({ modelo: guardado })
  }, [modeloServidor, hayEstado, guardarAjustes])

  const local = estado.data
  if (!local) return <p className="text-sm text-muted-foreground">{t('localModels.loading')}</p>
  const motorConfigurado = local.motor.configurado !== false

  const decimal = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const delCatalogo = catalogo.data?.modelos ?? []
  const enCatalogo = new Set(delCatalogo.map(m => m.id.toLowerCase()))
  const todas: Opcion[] = [
    ...delCatalogo.map(m => ({
      id: m.id, nombre: m.nombre, version: m.version ?? version(m.id), tamanoMb: m.tamanoMb, encaja: m.encaja, instalado: instalado(m.estado),
    })),
    ...(modelos.data?.modelos ?? [])
      .filter(m => instalado(m.estado) && !enCatalogo.has(m.id.toLowerCase()))
      .map(m => ({ id: m.id, nombre: m.id, version: version(m.id), tamanoMb: null, encaja: null, instalado: true })),
  ]
  // Primero los instalados (listos para encender); después el resto, en el orden del catálogo.
  const opciones = [...todas.filter(o => o.instalado), ...todas.filter(o => !o.instalado)]
  // Recomendado: las 4 de Qwen4 (destacado + paraTuPc); si no, la de mayor RAM que cabe con holgura.
  const recomendado = (delCatalogo.find(m => m.destacado && m.paraTuPc)
    ?? delCatalogo.filter(m => m.encaja === 'si').sort((a, b) => b.ramMinMb - a.ramMinMb)[0])?.id ?? null
  const seleccionado = opciones.find(o => o.id === elegidoActual)
    ?? opciones.find(o => o.instalado) ?? opciones.find(o => o.id === recomendado) ?? opciones[0]

  const encendido = local.servidor.estado === 'encendido'
  const arrancando = local.servidor.estado === 'arrancando'
  const ocupado = encender.isPending || apagar.isPending || ajustes.isPending
  const gb = (mb: number) => `${decimal.format(mb / 1024)} GB`

  function elegir(id: string) {
    setElegido(id)
    guardarElegido(id)
    setAbierta(false)
    guardarAjustes({ modelo: id })
  }

  // Chips de una opción: cabe/justo/no cabe, instalado o no y, si toca, recomendado.
  function chips(o: Opcion) {
    return (
      <>
        {o.encaja && <Badge variant="outline" className={fitColors[o.encaja]}>{t(`localModels.fit.${o.encaja}`)}</Badge>}
        <Badge variant="outline" className={o.instalado ? 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}>
          {t(o.instalado ? 'modeloLocal.installed' : 'modeloLocal.notInstalled')}
        </Badge>
        {o.id === recomendado && <Badge variant="secondary">{t('localModels.bestForPc')}</Badge>}
      </>
    )
  }

  function botonPrincipal() {
    if (!local!.motor.instalado || !motorConfigurado) {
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
      <p className="text-sm text-muted-foreground">{t('modeloLocal.llamaTitle', {
        nombre: seleccionado ? `${seleccionado.nombre}${seleccionado.version ? ` (${seleccionado.version})` : ''}` : '—',
      })}</p>

      {opciones.length > 0 ? (
        <div ref={caja} className="relative">
          <button
            type="button"
            aria-haspopup="listbox"
            aria-expanded={abierta}
            aria-label={t('modeloLocal.chooseLlamaModel')}
            onClick={() => setAbierta(valor => !valor)}
            className="flex w-full items-center gap-2 rounded-lg border p-2 text-left text-sm hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex flex-1 flex-wrap items-center gap-2">
              <span className="font-medium">
                {seleccionado?.nombre}
                {seleccionado?.version && <span className="font-normal text-muted-foreground"> ({seleccionado.version})</span>}
              </span>
              {seleccionado?.tamanoMb != null && <span className="text-muted-foreground">{gb(seleccionado.tamanoMb)}</span>}
              {seleccionado && chips(seleccionado)}
            </span>
            <ChevronDown className={`size-4 shrink-0 text-muted-foreground transition-transform ${abierta ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {abierta && (
            <ul
              role="listbox"
              aria-label={t('modeloLocal.chooseLlamaModel')}
              className="absolute z-20 mt-1 max-h-80 w-full divide-y overflow-y-auto rounded-lg border bg-popover text-popover-foreground shadow-lg"
            >
              {opciones.map(o => (
                <li
                  key={o.id}
                  role="option"
                  aria-selected={o.id === seleccionado?.id}
                  tabIndex={0}
                  onClick={() => elegir(o.id)}
                  onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); elegir(o.id) } }}
                  className={`flex cursor-pointer items-start gap-2 px-3 py-2 text-sm hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none ${o.id === seleccionado?.id ? 'bg-muted/40' : ''}`}
                >
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">
                        {o.nombre}
                        {o.version && <span className="font-normal text-muted-foreground"> ({o.version})</span>}
                      </span>
                      {chips(o)}
                    </span>
                    {o.tamanoMb != null && <span className="block text-xs text-muted-foreground">{gb(o.tamanoMb)}</span>}
                  </span>
                  {o.id === seleccionado?.id && <Check className="mt-0.5 size-4 shrink-0 text-emerald-500" aria-hidden />}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('modeloLocal.noLocalModels')}</p>
      )}

      {encendido && <p className="text-xs text-muted-foreground">{t('modeloLocal.llamaServesAll')}</p>}
      {local.servidor.estado === 'error' && local.servidor.error && (
        <p role="alert" className="text-sm text-destructive">{local.servidor.error}</p>
      )}
      {(!local!.motor.instalado || !motorConfigurado) && (
        <p role="alert" className="text-sm text-muted-foreground">
          {t('modeloLocal.motorNotConfigured')}
        </p>
      )}

      {botonPrincipal()}

      <div className="space-y-1">
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{t('localModels.strata.reasoningTitle')}</span>
          <select
            aria-describedby="llamacpp-reasoning-hint"
            value={local.ajustes.razonamiento ?? 'low'}
            disabled={!puedeGestionar || ajustes.isPending}
            onChange={(event) => guardarAjustes({ razonamiento: event.target.value as RazonamientoLocal })}
            className="h-9 rounded-md border bg-background px-2 text-sm"
          >
            <option value="low">{t('localModels.strata.reasoningLow')}</option>
            <option value="medium">{t('localModels.strata.reasoningMedium')}</option>
            <option value="high">{t('localModels.strata.reasoningHigh')}</option>
          </select>
        </label>
        <p id="llamacpp-reasoning-hint" className="text-xs text-muted-foreground">
          {t('localModels.strata.reasoningHint')}
        </p>
      </div>

      <div className="flex items-center gap-3">
        <Switch
          checked={local.ajustes.enRouter === true}
          disabled={!puedeGestionar || ocupado}
          onCheckedChange={(valor) => guardarAjustes({ enRouter: valor })}
          aria-label={t('modeloLocal.useInRouter')}
        />
        <span className="text-sm">{t('modeloLocal.useInRouter')}</span>
      </div>
    </div>
  )
}
