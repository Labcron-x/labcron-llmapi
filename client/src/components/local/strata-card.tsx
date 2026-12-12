import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import type { EstadoStrata as EstadoStrataBase, InfoPaquete, Paquete } from '@/pages/LocalModelsPage'

type RazonamientoStrata = 'off' | 'low' | 'medium' | 'high'

export type ActualizacionesStrata = {
  revisado: string
  hayActualizacion: boolean
  descargaBytes: number
  componentes: {
    id: string
    nombre: string
    instalado: string | null
    disponible: string | null
    estado: 'al-dia' | 'disponible' | 'otro'
    descargaBytes: number
  }[]
}

export type EstadoStrata = Omit<EstadoStrataBase, 'tarea'> & {
  tarea: { tipo: 'instalar' | 'encender' | 'actualizar'; registro: string[] } | null
  modelo: { descargado: boolean }
  ajustes: { razonamiento: RazonamientoStrata }
  actualizaciones?: ActualizacionesStrata | null
}

const strataKey = ['local-models', 'strata'] as const

const fitColors = {
  si: 'bg-green-500/15 text-green-700 dark:text-green-300',
  justo: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  no: 'bg-red-500/15 text-red-700 dark:text-red-300',
}

// compacto: versión de Arranque (paquete, razonamiento, encender y router). Lo que falta configurar
// (instalar, primera descarga, carpeta) se hace en Modelos locales (/locales#strata).
// incrustado (con compacto): sin Card propia, dentro de la pestaña Strata de «Modelo local» en Arranque.
export default function StrataCard({ puedeGestionar, compacto = false, incrustado = false, alConfigurar }: { puedeGestionar: boolean; compacto?: boolean; incrustado?: boolean; alConfigurar?: () => void }) {
  const { locale, t } = useI18n()
  const queryClient = useQueryClient()

  const strata = useQuery({
    queryKey: strataKey,
    queryFn: () => apiFetch<EstadoStrata>('/api/local/strata'),
    refetchInterval: (query) => {
      const data = query.state.data
      const active = Boolean(data?.tarea) || data?.servidor?.estado === 'arrancando'
      return active ? 2000 : 15000
    },
  })

  const mutationOptions = {
    meta: { silenceToast: true },
    onError: (error: Error) => toast.error(error.message),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: strataKey }),
  }
  const install = useMutation({
    ...mutationOptions,
    mutationFn: () => apiFetch('/api/local/strata/instalar', { method: 'POST' }),
  })
  const encender = useMutation({
    ...mutationOptions,
    mutationFn: () => apiFetch('/api/local/strata/encender', { method: 'POST' }),
  })
  const apagar = useMutation({
    ...mutationOptions,
    mutationFn: () => apiFetch('/api/local/strata/apagar', { method: 'POST' }),
  })
  const setSettings = useMutation({
    ...mutationOptions,
    mutationFn: (payload: { enRouter?: boolean; modelo?: string; paquete?: Paquete; carpeta?: string | null; razonamiento?: RazonamientoStrata }) =>
      apiFetch('/api/local/strata/ajustes', { method: 'PUT', body: JSON.stringify(payload) }),
  })

  const desinstalar = useMutation({
    ...mutationOptions,
    mutationFn: ({ modelo, tamano }: { modelo: string; tamano: string | null }) => apiFetch(
      `/api/local/strata/modelos/${encodeURIComponent(modelo)}${tamano ? `?tamano=${encodeURIComponent(tamano)}` : ''}`,
      { method: 'DELETE' },
    ),
  })

  const revisar = useMutation({
    mutationFn: () => apiFetch<ActualizacionesStrata>('/api/local/strata/actualizaciones'),
    onError: () => toast.error(t('localModels.strata.checkUpdatesError')),
  })
  const actualizar = useMutation({
    ...mutationOptions,
    mutationFn: () => apiFetch('/api/local/strata/actualizar', { method: 'POST' }),
  })

  const data = strata.data
  const actualizaciones = revisar.data ?? data?.actualizaciones ?? null
  const canManage = puedeGestionar
  const decimal = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const mbToGb = (mb: number) => decimal.format(mb / 1024)
  const gb = (value: number) => decimal.format(value)

  const selectedPackage = data?.ajustes?.paquete
  const selected = data?.paquetes?.find(p => p.id === selectedPackage) ?? data?.paquetes?.[0]
  const modeloElegido = data?.modelos?.find(m => m.id === (data.ajustes.modelo ?? data.modelo.familia))
  const titulo = `Motor Local Strata · ${modeloElegido?.nombre ?? 'Qwen4-35B-A3B'}`

  // «Rinde mejor con una tarjeta de X GB»; en los otros modelos, además, la memoria que pide Strata para correrlo.
  function packageNote(paquete: InfoPaquete) {
    if (paquete.memoriaGb == null) return t('localModels.strata.packageBetter', { gb: paquete.vramIdealGb ?? 0 })
    return t(paquete.memoriaTotal ? 'localModels.strata.packageNeedsTotal' : 'localModels.strata.packageNeedsRam', { gb: gb(paquete.memoriaGb) })
  }

  function modelSelector() {
    const modelos = data!.modelos ?? []
    if (modelos.length < 2) return null
    const locked = data!.servidor.estado === 'arrancando' || data!.servidor.estado === 'encendido'
    const label = t('localModels.strata.chooseModel')
    return (
      <div className="space-y-1">
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{label}</span>
          <select
            aria-label={label}
            value={data!.ajustes.modelo ?? modelos[0].id}
            disabled={!canManage || locked || setSettings.isPending}
            onChange={(event) => setSettings.mutate({ modelo: event.target.value })}
            className="h-9 max-w-full rounded-md border bg-background px-2 text-sm"
          >
            {modelos.map(m => <option key={m.id} value={m.id}>{m.nombre}</option>)}
          </select>
        </label>
        {!incrustado && modeloElegido && <p className="text-xs text-muted-foreground">{modeloElegido.descripcion}</p>}
        {!incrustado && locked && <p className="text-xs text-muted-foreground">{t('localModels.strata.modelLocked')}</p>}
      </div>
    )
  }

  // Solo en Modelos locales (vista completa): baja a «Recomendados», donde están los modelos chicos de llama.cpp.
  function smallModelsHint() {
    return (
      <p className="text-xs text-muted-foreground">
        {t('localModels.strata.smallModels')}{' '}
        <a
          href="#recomendados"
          onClick={(e) => { e.preventDefault(); document.getElementById('recomendados')?.scrollIntoView({ block: 'start' }) }}
          className="font-medium text-primary underline underline-offset-4"
        >
          {t('localModels.strata.smallModelsLink')}
        </a>
      </p>
    )
  }

  // Llegar desde Arranque con #strata: bajar hasta esta tarjeta cuando ya cargó.
  const cargada = Boolean(data)
  useEffect(() => {
    if (!compacto && cargada && window.location.hash === '#strata') document.getElementById('strata')?.scrollIntoView({ block: 'start' })
  }, [compacto, cargada])

  function handleStart() {
    if (data?.conflictoMotorLocal) {
      if (!window.confirm(t('localModels.strata.conflictWarning'))) return
    }
    encender.mutate()
  }

  function pickPackage(id: Paquete) {
    setSettings.mutate({ paquete: id })
  }

  function retry() {
    if (!data?.instalado || data.tarea?.tipo === 'instalar') install.mutate()
    else encender.mutate()
  }

  function packageSelector() {
    const locked = data!.servidor.estado === 'arrancando' || data!.servidor.estado === 'encendido'
    return (
      <div className="space-y-2">
        <div role="radiogroup" aria-label={t('localModels.strata.choosePackage')} className="grid gap-2">
          {data!.paquetes.map((paquete: InfoPaquete) => {
            const selectedOption = paquete.id === data!.ajustes.paquete
            const bajado = instaladoDe(paquete)
            const desactivado = !canManage || locked || paquete.encaja === 'no'
            return (
              <div
                key={paquete.id}
                className={`flex flex-wrap items-center gap-2 rounded-lg border text-sm transition-colors ${selectedOption ? 'border-primary bg-primary/10' : 'hover:bg-muted'}`}
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedOption}
                  disabled={desactivado}
                  onClick={() => pickPackage(paquete.id)}
                  className="flex flex-wrap items-center gap-2 py-2 pl-2 text-left"
                >
                  <span className="font-medium">{paquete.nombre}</span>
                  <span className="text-muted-foreground">{mbToGb(paquete.tamanoMb)} GB</span>
                  <Badge variant="outline" className={fitColors[paquete.encaja]}>
                    {t(`localModels.fit.${paquete.encaja}`)}
                  </Badge>
                  {paquete.recomendado && (
                    <Badge variant="secondary">{t('localModels.strata.recommendedBadge')}</Badge>
                  )}
                </button>
                {/* Solo si este tamaño ya está bajado: junto a sus etiquetas, como un chip más. */}
                {bajado && botonDesinstalar(bajado, `${modeloElegido?.nombre ?? ''} ${paquete.nombre}`.trim())}
                {/* El resto de la fila también elige el tamaño (con el teclado se usa la opción de la izquierda). */}
                <span
                  aria-hidden
                  onClick={() => { if (!desactivado) pickPackage(paquete.id) }}
                  className={`flex min-w-0 flex-1 items-center justify-end self-stretch py-2 pr-2 text-xs text-muted-foreground ${desactivado ? '' : 'cursor-pointer'}`}
                >
                  {packageNote(paquete)}
                </span>
              </div>
            )
          })}
        </div>
        <p className="text-xs text-muted-foreground">{t('localModels.strata.packageHint')}</p>
        {smallModelsHint()}
        {locked && <p className="text-xs text-muted-foreground">{t('localModels.strata.packageLocked')}</p>}
        {selected?.encaja === 'no' && (
          <p role="alert" className="text-sm text-destructive">{t('localModels.strata.packageNoFit')}</p>
        )}
      </div>
    )
  }

  function packageSelect() {
    const locked = data!.servidor.estado === 'arrancando' || data!.servidor.estado === 'encendido'
    return (
      <div className="relative rounded-lg border p-2 text-sm focus-within:ring-2 focus-within:ring-ring">
        <span className="flex flex-wrap items-center gap-2 pr-6">
          <span className="font-medium">{selected?.nombre}</span>
          {selected && <span className="text-muted-foreground">{mbToGb(selected.tamanoMb)} GB</span>}
          {selected && (
            <Badge variant="outline" className={fitColors[selected.encaja]}>{t(`localModels.fit.${selected.encaja}`)}</Badge>
          )}
          {selected?.recomendado && <Badge variant="secondary">{t('localModels.strata.recommendedBadge')}</Badge>}
        </span>
        <ChevronDown className="pointer-events-none absolute right-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        {/* Select nativo e invisible encima de la caja: accesible y con teclado. Solo se eligen los que caben. */}
        <select
          aria-label={t('localModels.strata.choosePackage')}
          value={data!.ajustes.paquete}
          disabled={!canManage || locked || setSettings.isPending}
          onChange={(event) => pickPackage(event.target.value as Paquete)}
          className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        >
          {data!.paquetes.map((paquete: InfoPaquete) => (
            <option key={paquete.id} value={paquete.id} disabled={paquete.encaja === 'no'}>
              {`${paquete.nombre} · ${mbToGb(paquete.tamanoMb)} GB · ${t(`localModels.fit.${paquete.encaja}`)}`}
            </option>
          ))}
        </select>
      </div>
    )
  }

  type Instalado = NonNullable<EstadoStrata['instalados']>[number]
  const sinVersion = (texto: string) => texto.toLowerCase().replace(/v\d+/g, '').replace(/[^a-z0-9]/g, '')
  // El tamaño bajado de un paquete del modelo elegido: «Qwen4-35B-A3B-Compact» es Compact, «Inkling-2-Mini-SQv2-20» es SQ-20.
  function instaladoDe(paquete: InfoPaquete): Instalado | undefined {
    return (data!.instalados ?? []).find(i => i.modelo === (data!.ajustes.modelo ?? data!.modelo.familia ?? 'qwen4-35b-a3b') && i.tamano !== null
      && [paquete.id, paquete.nombre].some(n => sinVersion(i.tamano!).endsWith(sinVersion(n))))
  }
  const bloqueadoDesinstalar = () => data!.servidor.estado === 'arrancando' || data!.servidor.estado === 'encendido' || data!.tarea !== null

  function botonDesinstalar(instalado: Instalado, etiqueta: string) {
    return (
      <Button
        size="sm"
        variant="outline"
        className="h-7 shrink-0 rounded-full px-3 text-xs"
        aria-label={`${t('localModels.strata.uninstall')} ${etiqueta}`}
        title={bloqueadoDesinstalar() ? t('localModels.strata.uninstallLocked') : undefined}
        disabled={!canManage || bloqueadoDesinstalar() || desinstalar.isPending}
        onClick={() => {
          if (window.confirm(t('localModels.strata.uninstallConfirm', { nombre: etiqueta, gb: gb(instalado.gb) }))) {
            desinstalar.mutate({ modelo: instalado.modelo, tamano: instalado.tamano })
          }
        }}
      >
        {t('localModels.strata.uninstall')}
      </Button>
    )
  }

  function storageSelector() {
    const storage = data!.almacenamiento
    const locked = data!.servidor.estado === 'arrancando' || data!.servidor.estado === 'encendido'
    const options = storage.opciones.some(o => o.carpeta === storage.carpeta)
      ? storage.opciones
      : [...storage.opciones, { carpeta: storage.carpeta, libresGb: storage.libresGb, alcanza: storage.alcanza }]
    const label = t('localModels.strata.storageTitle')
    return (
      <div className="space-y-1">
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{label}</span>
          <select
            aria-label={label}
            value={storage.automatica ? '' : storage.carpeta}
            disabled={!canManage || locked || setSettings.isPending}
            onChange={(event) => setSettings.mutate({ carpeta: event.target.value === '' ? null : event.target.value })}
            className="h-9 rounded-md border bg-background px-2 text-sm"
          >
            <option value="">{t('localModels.strata.storageAuto')}</option>
            {options.map(option => (
              <option key={option.carpeta} value={option.carpeta}>
                {t('localModels.strata.storageOption', { carpeta: option.carpeta, gb: gb(option.libresGb) })}
                {option.alcanza ? '' : ` · ${t('localModels.strata.storageNoRoom')}`}
              </option>
            ))}
          </select>
        </label>
        <p className="text-xs text-muted-foreground">
          {t('localModels.strata.storageNeeds', { necesarios: gb(storage.necesariosGb), libres: gb(storage.libresGb), carpeta: storage.carpeta })}
        </p>
        {locked && <p className="text-xs text-muted-foreground">{t('localModels.strata.storageLocked')}</p>}
        {!storage.alcanza && (
          <p role="alert" className="text-sm text-destructive">
            {t('localModels.strata.storageFull', { carpeta: storage.carpeta, falta: gb(Math.max(storage.necesariosGb - storage.libresGb, 0)) })}
          </p>
        )}
      </div>
    )
  }

  function panelActions(encendido: boolean) {
    if (!canManage || data!.tarea?.tipo === 'instalar') return null
    const label = t('localModels.strata.openPanel')
    return (
      <>
        {encendido ? (
          <a
            href={`http://127.0.0.1:${data!.servidor.puerto}/`}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: 'outline' })}
          >
            <ExternalLink aria-hidden="true" /> {label}
          </a>
        ) : (
          <Button variant="outline" disabled className="disabled:pointer-events-auto" title={t('localModels.strata.openPanelOff')}>
            <ExternalLink aria-hidden="true" /> {label}
          </Button>
        )}
        <Button variant="outline" onClick={async () => {
          try {
            const { clave } = await apiFetch<{ clave: string }>('/api/local/strata/clave')
            await navigator.clipboard.writeText(clave)
            toast.success(t('localModels.strata.keyCopied'))
          } catch {
            toast.error(t('localModels.strata.keyCopyFailed'))
          }
        }}>
          {t('localModels.strata.copyKey')}
        </Button>
        {!compacto && (
          <Button variant="outline" size="sm" disabled={revisar.isPending} onClick={() => revisar.mutate()}>
            {t('localModels.strata.checkUpdates')}
          </Button>
        )}
      </>
    )
  }

  function updatesSection() {
    if (!actualizaciones) return null
    const actualizando = data!.tarea?.tipo === 'actualizar'
    const hora = new Date(actualizaciones.revisado).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">{t('localModels.strata.checkedAt', { hora })}</span>
          {actualizando ? (
            <Button size="sm" variant="outline" disabled>{t('localModels.strata.updating')}</Button>
          ) : actualizaciones.hayActualizacion ? (
            <Button size="sm" disabled={!canManage || actualizar.isPending} onClick={() => actualizar.mutate()}>
              {t('localModels.strata.updateNow', { mb: Math.round(actualizaciones.descargaBytes / 1048576) })}
            </Button>
          ) : (
            <span className="text-sm text-muted-foreground">{t('localModels.strata.upToDate')}</span>
          )}
        </div>
        <ul className="space-y-1">
          {actualizaciones.componentes.map(componente => (
            <li key={componente.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{componente.nombre}</span>
              <span className="text-muted-foreground">
                {componente.instalado ?? '—'} → {componente.disponible ?? '—'}
              </span>
              {componente.estado === 'al-dia' && (
                <Badge variant="outline" className="bg-green-500/15 text-green-700 dark:text-green-300">
                  {t('localModels.strata.current')}
                </Badge>
              )}
              {componente.estado === 'disponible' && (
                <Badge variant="outline" className="bg-amber-500/15 text-amber-700 dark:text-amber-300">
                  {t('localModels.strata.updateAvailable')}
                </Badge>
              )}
            </li>
          ))}
        </ul>
      </div>
    )
  }

  function mainButton() {
    const enCurso = Boolean(data!.tarea) || data!.servidor.estado !== 'apagado'
    if (compacto && !enCurso && (!data!.instalado || !data!.modelo.descargado)) {
      return (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-muted-foreground">{t('localModels.strata.notReady')}</p>
          <Button onClick={alConfigurar}>{t('localModels.strata.configure')}</Button>
        </div>
      )
    }
    if (!data!.instalado) {
      if (data!.tarea?.tipo === 'instalar') {
        return <Button disabled>{t('localModels.strata.installing')}</Button>
      }
      return (
        <Button disabled={!canManage || install.isPending} onClick={() => install.mutate()}>
          {t('localModels.strata.install')}
        </Button>
      )
    }

    if (data!.servidor.estado === 'encendido') {
      return (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{t('localModels.strata.on')}</Badge>
            {data!.modelo.id && (
              <span className="flex items-center gap-2">
                <span className="font-mono text-xs">{data!.modelo.id}</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => { if (navigator.clipboard && data!.modelo.id) void navigator.clipboard.writeText(data!.modelo.id).catch(() => {}) }}
                >
                  {t('localModels.strata.copyModelId')}
                </Button>
              </span>
            )}
            <Button disabled={!canManage || apagar.isPending} onClick={() => apagar.mutate()}>
              {t('localModels.strata.stop')}
            </Button>
            {panelActions(true)}
            {!compacto && (
              <a href={`${import.meta.env.BASE_URL}monitor`} className="text-sm font-medium text-primary underline underline-offset-4">
                {t('monitor.view')}
              </a>
            )}
          </div>
        </div>
      )
    }

    if (data!.servidor.estado === 'arrancando' || data!.tarea?.tipo === 'encender') {
      const descarga = data!.descarga
      const downloading = descarga !== null && descarga.descargadosGb < descarga.totalGb
      const text = downloading
        ? t('localModels.strata.downloading', {
          descargados: gb(descarga.descargadosGb), total: gb(descarga.totalGb),
          porcentaje: Math.floor((descarga.descargadosGb / descarga.totalGb) * 100),
        })
        // Archivos completos (aunque nunca haya encendido): ya no descarga, está cargando en memoria.
        : t(data!.modelo.descargado || (descarga !== null && descarga.totalGb > 0 && descarga.descargadosGb >= descarga.totalGb)
          ? 'localModels.strata.loading' : 'localModels.strata.preparing')
      return (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {downloading ? (
              <progress
                aria-label={text}
                value={descarga.descargadosGb}
                max={descarga.totalGb}
                className="h-2 w-full max-w-64 accent-primary"
              />
            ) : (
              <div
                role="progressbar"
                aria-label={text}
                aria-valuetext={text}
                className="h-2 w-full max-w-64 overflow-hidden rounded-full bg-muted"
              >
                <div className="h-full w-1/3 translate-x-[300%] rounded-full bg-primary animate-[enter_1.5s_linear_infinite] [--tw-enter-translate-x:-400%] motion-reduce:translate-x-full motion-reduce:animate-none" />
              </div>
            )}
            <span className="text-sm text-muted-foreground">{text}</span>
          </div>
          <div>
            <Button variant="outline" disabled={!canManage || apagar.isPending} onClick={() => apagar.mutate()}>
              {t('localModels.strata.cancel')}
            </Button>
          </div>
        </div>
      )
    }

    if (data!.servidor.estado === 'error') {
      return (
        <div className="flex flex-col gap-2">
          <p role="alert" className="text-sm text-destructive">{data!.servidor.error ?? t('localModels.strata.retry')}</p>
          <Button disabled={!canManage || install.isPending || encender.isPending} onClick={retry}>
            {t('localModels.strata.retry')}
          </Button>
        </div>
      )
    }

    const firstDownload = !data!.modelo.descargado
    if (firstDownload) {
      return (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">
            {t('localModels.strata.downloadHint', { gb: gb((selected?.descargaMb ?? 0) / 1000) })}
          </p>
          <Button disabled={!canManage || encender.isPending || !data!.almacenamiento.alcanza} onClick={handleStart}>
            {t('localModels.strata.downloadAndStart')}
          </Button>
        </div>
      )
    }

    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={!canManage || encender.isPending || !data!.almacenamiento.alcanza} onClick={handleStart}>
          {t('localModels.strata.start')}
        </Button>
        {panelActions(false)}
      </div>
    )
  }

  function renderDetails() {
    if (data?.tarea?.registro && data.tarea.registro.length > 0) {
      return (
        <details className="space-y-1">
          <summary className="cursor-pointer text-xs text-muted-foreground">{t('localModels.strata.viewDetails')}</summary>
          <pre className="whitespace-pre-wrap break-words text-xs">{data.tarea.registro.join('\n')}</pre>
        </details>
      )
    }
    return null
  }

  if (incrustado && (strata.isLoading || !data || !data.soportado)) {
    return <p className="text-sm text-muted-foreground">{t(strata.isLoading ? 'localModels.loading' : 'localModels.strata.unsupported')}</p>
  }

  if (strata.isLoading) {
    return (
      <Card>
        <CardHeader><CardTitle role="heading" aria-level={2}>{titulo}</CardTitle></CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">{t('localModels.loading')}</p>
        </CardContent>
      </Card>
    )
  }

  if (!data || !data.soportado) {
    return (
      <Card>
        <CardHeader><CardTitle role="heading" aria-level={2}>{titulo}</CardTitle></CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">{t('localModels.strata.unsupported')}</p>
        </CardContent>
      </Card>
    )
  }

  const contenido = (
    <>
        {incrustado
          ? <p className="text-sm text-muted-foreground">{titulo}</p>
          : <p className="text-sm text-muted-foreground">{t(compacto ? 'localModels.strata.descriptionShort' : 'localModels.strata.description')}</p>}

        {modelSelector()}

        {compacto ? packageSelect() : packageSelector()}

        {!compacto && storageSelector()}

        <div className="space-y-1">
          <label className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">{t('localModels.strata.reasoningTitle')}</span>
            <select
              aria-describedby={compacto ? undefined : 'strata-reasoning-hint'}
              value={data.ajustes.razonamiento ?? 'low'}
              disabled={!canManage || setSettings.isPending}
              onChange={(event) => setSettings.mutate({ razonamiento: event.target.value as RazonamientoStrata })}
              className="h-9 rounded-md border bg-background px-2 text-sm"
            >
              <option value="off">{t('localModels.strata.reasoningOff')}</option>
              <option value="low">{t('localModels.strata.reasoningLow')}</option>
              <option value="medium">{t('localModels.strata.reasoningMedium')}</option>
              <option value="high">{t('localModels.strata.reasoningHigh')}</option>
            </select>
          </label>
          {!compacto && (
            <p id="strata-reasoning-hint" className="text-xs text-muted-foreground">
              {t('localModels.strata.reasoningHint')}
            </p>
          )}
        </div>

        {data.conflictoMotorLocal && data.instalado && data.servidor.estado !== 'encendido' && (
          <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">{t('localModels.strata.conflictWarning')}</p>
        )}

        {mainButton()}

        {!compacto && updatesSection()}

        <div className="flex items-center gap-3">
          <Switch
            checked={data.ajustes.enRouter}
            disabled={!canManage || setSettings.isPending}
            onCheckedChange={(enRouter) => setSettings.mutate({ enRouter })}
            aria-label={t('localModels.strata.useInRouter')}
          />
          <span className="text-sm">{t('localModels.strata.useInRouter')}</span>
        </div>
        {!incrustado && <p className="text-xs text-muted-foreground">{t('localModels.strata.useInRouterHint')}</p>}

        {!compacto && renderDetails()}
    </>
  )

  if (incrustado) return <div className="space-y-4">{contenido}</div>

  return (
    <Card id={compacto ? undefined : 'strata'} className={compacto ? 'rounded-3xl' : undefined}>
      <CardHeader><CardTitle role="heading" aria-level={2}>{titulo}</CardTitle></CardHeader>
      <CardContent className="space-y-4">{contenido}</CardContent>
    </Card>
  )
}
