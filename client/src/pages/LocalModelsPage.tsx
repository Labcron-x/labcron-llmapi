import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import StrataCard from '@/components/local/strata-card'
import CarpetaLlamaCpp from '@/components/local/carpeta-llamacpp'

type Settings = { autoArranque: boolean; contexto: number }

type LocalStatus = {
  hardware: {
    ramTotalMb: number
    ramLibreMb: number
    cpuNucleos: number
    gpus: { nombre: string; vramMb: number | null }[]
  }
  motor: {
    instalado: boolean
    version: string | null
    backend: string | null
    backendSugerido: string
    backends: string[]
  }
  servidor: { estado: 'apagado' | 'arrancando' | 'encendido' | 'error'; error: string | null }
  ajustes: Settings
  tarea: { fase: 'descargando' | 'verificando' | 'extrayendo'; progreso: number; error: string | null } | null
  puedeGestionar: boolean
}

type LocalModel = {
  id: string
  estado: 'no' | 'descargando' | 'incompleto' | 'descargado' | 'cargado' | 'error'
  progreso: number | null
  vision: boolean
  error: string | null
}

type CatalogModel = LocalModel & {
  nombre: string
  version?: string
  descripcion: { es: string; en: string }
  tamanoMb: number
  ramMinMb: number
  herramientas: boolean
  encaja: 'si' | 'justo' | 'no'
  paraTuPc: boolean
  fuente?: string
  destacado?: boolean
}

type ModeloRecomendado = {
  id: string
  nombre: string
  repo: string
  quant: string
  tamanoMb: number
  ramMinMb: number
  contexto: number | null
  vision: boolean
  herramientas: true
  descargas: number
  likes: number
  publicado: string
  nuevo: boolean
  encaja: 'si' | 'justo' | 'no'
  estado: 'no' | 'descargando' | 'incompleto' | 'descargado' | 'cargado' | 'error'
  progreso: number | null
  error: string | null
}

type ListaRecomendados = {
  fecha: string | null
  modelos: ModeloRecomendado[]
}

// El `--model` de Strata: compact/balanced/ultra en Qwen4, Q4_K_M, SQ-10... en los otros modelos.
export type Paquete = string

export type InfoPaquete = {
  id: Paquete
  nombre: string
  tamanoMb: number
  descargaMb: number
  vramIdealGb: number | null
  memoriaGb?: number | null
  memoriaTotal?: boolean
  recomendado: boolean
  encaja: 'si' | 'justo' | 'no'
}

export type EstadoStrata = {
  soportado: boolean
  instalado: boolean
  version: string | null
  tarea: { tipo: 'instalar' | 'encender'; registro: string[] } | null
  servidor: { estado: 'apagado' | 'arrancando' | 'encendido' | 'error'; puerto: number; error: string | null }
  modelo: { id: string | null; familia?: string; paquete: Paquete }
  modelos?: { id: string; nombre: string; descripcion: string }[]
  paquetes: InfoPaquete[]
  listos?: { modelo: string; nombre: string; paquete: string; encaja: 'si' | 'justo' | 'no' }[]
  instalados?: { modelo: string; nombre: string; tamano: string | null; gb: number }[]
  ajustes: { enRouter: boolean; puerto: number; modelo?: string; paquete: Paquete }
  hardware: { ramGb: number; vramGb: number | null; recomendado: Paquete }
  conflictoMotorLocal: boolean
  almacenamiento: {
    carpeta: string
    automatica: boolean
    libresGb: number
    necesariosGb: number
    alcanza: boolean
    opciones: { carpeta: string; libresGb: number; alcanza: boolean }[]
  }
  descarga: { descargadosGb: number; totalGb: number } | null
}

type SearchResult = { repo: string; descargas: number }
type FileOption = { id: string; quant: string; tamanoMb: number }

const statusKey = ['local-models', 'estado'] as const
const catalogKey = ['local-models', 'catalogo'] as const
const modelsKey = ['local-models', 'modelos'] as const
const recomendadosKey = ['local-models', 'recomendados'] as const
const contextSizes = [4096, 8192, 16384, 32768]
const fitColors = {
  si: 'bg-green-500/15 text-green-700 dark:text-green-300',
  justo: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  no: 'bg-red-500/15 text-red-700 dark:text-red-300',
}

function Progress({ value, label }: { value: number | null; label: string }) {
  // Con el porcentaje al lado (sin dato todavía: «…»).
  return (
    <span className="flex w-full max-w-72 items-center gap-2">
      <progress
        role="progressbar"
        aria-label={label}
        aria-valuenow={value ?? undefined}
        aria-valuemin={0}
        aria-valuemax={100}
        max={100}
        value={value ?? undefined}
        className="h-2 min-w-0 flex-1 accent-primary"
      />
      <span className="w-10 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
        {value === null ? '…' : `${Math.round(value)}%`}
      </span>
    </span>
  )
}

export default function LocalModelsPage() {
  const { locale, t } = useI18n()
  const queryClient = useQueryClient()
  const [backendChoice, setBackendChoice] = useState<string | null>(null)
  const [searchText, setSearchText] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [repo, setRepo] = useState('')

  function refetchInterval() {
    const status = queryClient.getQueryData<LocalStatus>(statusKey)
    const catalog = queryClient.getQueryData<{ modelos: CatalogModel[] }>(catalogKey)
    const models = queryClient.getQueryData<{ modelos: LocalModel[] }>(modelsKey)
    const recomendados = queryClient.getQueryData<ListaRecomendados>(recomendadosKey)
    return status?.tarea || status?.servidor.estado === 'arrancando' ||
      catalog?.modelos.some(model => model.estado === 'descargando') ||
      models?.modelos.some(model => model.estado === 'descargando') ||
      (recomendados?.modelos ?? []).some(model => model.estado === 'descargando') ? 1500 : 15000
  }

  const status = useQuery({
    queryKey: statusKey,
    queryFn: () => apiFetch<LocalStatus>('/api/local/estado'),
    refetchInterval,
  })
  const catalog = useQuery({
    queryKey: catalogKey,
    queryFn: () => apiFetch<{ modelos: CatalogModel[] }>('/api/local/catalogo'),
    refetchInterval,
  })
  const models = useQuery({
    queryKey: modelsKey,
    queryFn: () => apiFetch<{ modelos: LocalModel[] }>('/api/local/modelos'),
    refetchInterval,
  })
  const recomendados = useQuery({
    queryKey: recomendadosKey,
    queryFn: () => apiFetch<ListaRecomendados>('/api/local/recomendados'),
    refetchInterval,
  })
  const search = useQuery({
    queryKey: ['local-model-search', searchTerm],
    queryFn: () => apiFetch<{ resultados: SearchResult[] }>(`/api/local/buscar?q=${encodeURIComponent(searchTerm)}`),
    enabled: searchTerm.length >= 2,
  })
  const files = useQuery({
    queryKey: ['local-model-files', repo],
    queryFn: () => apiFetch<{ opciones: FileOption[] }>(`/api/local/buscar/archivos?repo=${encodeURIComponent(repo)}`),
    enabled: Boolean(repo),
  })

  const mutationOptions = {
    meta: { silenceToast: true },
    onError: (error: Error) => toast.error(error.message),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['local-models'] }),
  }
  const install = useMutation({
    ...mutationOptions,
    mutationFn: (backend: string) => apiFetch('/api/local/motor/instalar', {
      method: 'POST',
      body: JSON.stringify({ backend }),
    }),
  })
  const setServer = useMutation({
    ...mutationOptions,
    mutationFn: (action: 'encender' | 'apagar') => apiFetch(`/api/local/servidor/${action}`, { method: 'POST' }),
  })
  const setSettings = useMutation({
    ...mutationOptions,
    mutationFn: (settings: Partial<Settings>) => apiFetch('/api/local/ajustes', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),
  })
  const download = useMutation({
    ...mutationOptions,
    mutationFn: (id: string) => apiFetch('/api/local/modelos', { method: 'POST', body: JSON.stringify({ id }) }),
  })
  const remove = useMutation({
    ...mutationOptions,
    mutationFn: (id: string) => apiFetch(`/api/local/modelos?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  })
  const refreshRecomendados = useMutation({
    ...mutationOptions,
    mutationFn: () => apiFetch('/api/local/recomendados?forzar=1'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: recomendadosKey }),
  })

  const data = status.data
  const canManage = data?.puedeGestionar === true
  const engineReady = data?.motor.instalado === true
  const installing = Boolean(data?.tarea && !data.tarea.error)
  const serverOn = data?.servidor.estado === 'encendido'
  const backend = backendChoice && data?.motor.backends.includes(backendChoice)
    ? backendChoice
    : data?.motor.backendSugerido
  const backendItems = data?.motor.backends.map(value => ({
    value,
    label: value === data.motor.backendSugerido ? t('localModels.recommendedBackend', { backend: value }) : value,
  }))
  const catalogo = catalog.data?.modelos ?? []
  const recommended = catalogo.filter(model => model.fuente !== 'unsloth').sort((a, b) => a.ramMinMb - b.ramMinMb)
  const unslothModels = catalogo.filter(model => model.fuente === 'unsloth').sort((a, b) => {
    const destacados = Number(Boolean(b.destacado)) - Number(Boolean(a.destacado))
    if (destacados || !a.destacado) return destacados
    return Number(Boolean(b.paraTuPc)) - Number(Boolean(a.paraTuPc)) || a.ramMinMb - b.ramMinMb
  })
  const modelosRecomendados = recomendados.data?.modelos ?? []
  const localModels = models.data?.modelos
  const downloadDisabled = !canManage || !engineReady || download.isPending
  const decimal = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const integer = new Intl.NumberFormat(locale)
  const gb = (mb: number) => t('localModels.gb', { amount: decimal.format(mb / 1024) })
  const vram = Math.max(0, ...(data?.hardware.gpus.map(gpu => gpu.vramMb ?? 0) ?? []))

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const term = searchText.trim()
    if (!canManage || term.length < 2 || search.isFetching) return
    setRepo('')
    if (term === searchTerm) void search.refetch()
    else setSearchTerm(term)
  }

  function deleteButton(id: string, name: string) {
    return (
      <Button
        variant="outline"
        size="sm"
        disabled={!canManage || remove.isPending}
        onClick={() => {
          if (window.confirm(t('localModels.confirmDelete', { name }))) remove.mutate(id)
        }}
      >
        {t('localModels.delete')}
      </Button>
    )
  }

  function downloadButton(model: Pick<CatalogModel, 'id' | 'nombre' | 'encaja' | 'estado'>) {
    if (model.estado !== 'no' && model.estado !== 'incompleto' && model.estado !== 'error') return null
    return (
      <Button
        size="sm"
        disabled={downloadDisabled}
        aria-describedby={engineReady ? undefined : 'local-model-engine-required'}
        onClick={() => {
          if (model.encaja !== 'no' || window.confirm(t('localModels.confirmFit'))) download.mutate(model.id)
        }}
      >
        {t(model.estado === 'error' ? 'localModels.retry'
          : model.estado === 'incompleto' ? 'localModels.resume' : 'localModels.download')}
      </Button>
    )
  }

  function catalogRow(model: CatalogModel) {
    const version = model.version ?? (model.id.includes(':') ? model.id.slice(model.id.indexOf(':') + 1) : null)
    return (
      <li key={model.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="w-full min-w-0 space-y-1 sm:flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium">
              {model.nombre}
              {version && <span className="font-normal text-muted-foreground"> ({version})</span>}
            </h3>
            {model.fuente === 'unsloth' && model.paraTuPc && <Badge>{t('localModels.bestForPc')}</Badge>}
            <Badge variant="outline" className={fitColors[model.encaja]}>{t(`localModels.fit.${model.encaja}`)}</Badge>
            {model.estado === 'error' && <Badge variant="outline">{t('localModels.modelState.error')}</Badge>}
          </div>
          <p className="text-muted-foreground">{model.descripcion[locale === 'es' ? 'es' : 'en']}</p>
          {model.estado === 'error' && <p role="alert" className="text-destructive wrap-anywhere">{model.error}</p>}
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
            <span>{gb(model.tamanoMb)}</span>
            {model.vision && <Badge variant="outline">{t('localModels.vision')}</Badge>}
            {model.herramientas && <Badge variant="outline">{t('localModels.tools')}</Badge>}
          </div>
        </div>
        {downloadButton(model)}
        {model.estado === 'descargando' && (
          <Progress value={model.progreso} label={t('localModels.downloadProgress', { name: model.nombre })} />
        )}
        {(model.estado === 'descargado' || model.estado === 'cargado') && (
          <div className="flex items-center gap-2">
            <Badge variant="secondary">{t('localModels.installed')}</Badge>
            {deleteButton(model.id, model.nombre)}
          </div>
        )}
      </li>
    )
  }

  return (
    <div>
      <PageHeader title={t('localModels.title')} />
      {status.isLoading && <p className="text-sm text-muted-foreground">{t('localModels.loading')}</p>}
      {status.error && <p role="alert" className="text-sm text-destructive">{status.error.message}</p>}
      {data && (
        <div className="space-y-6">
          {!canManage && <p role="status" className="text-sm text-muted-foreground">{t('localModels.localOnly')}</p>}
          <Card>
            <CardHeader><CardTitle role="heading" aria-level={2}>{t('localModels.hardware')}</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              <p>{t('localModels.ram', { total: gb(data.hardware.ramTotalMb), free: gb(data.hardware.ramLibreMb) })}</p>
              <p>{t('localModels.cores', { count: integer.format(data.hardware.cpuNucleos) })}</p>
              {data.hardware.gpus.length ? (
                <ul className="space-y-1">
                  {data.hardware.gpus.map((gpu, index) => (
                    <li key={index}>
                      {gpu.nombre} · {gpu.vramMb === null ? t('localModels.unknownVram') : t('localModels.vram', { size: gb(gpu.vramMb) })}
                    </li>
                  ))}
                </ul>
              ) : <p className="text-muted-foreground">{t('localModels.noGpu')}</p>}
            </CardContent>
          </Card>

          <StrataCard puedeGestionar={canManage} />

          <Card>
            <CardHeader><CardTitle role="heading" aria-level={2}>{t('localModels.engine')}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <p>{engineReady
                ? t('localModels.engineVersion', { version: data.motor.version ?? '', backend: data.motor.backend ?? '' })
                : t('localModels.notInstalled')}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  items={backendItems}
                  value={backend}
                  onValueChange={setBackendChoice}
                  disabled={!canManage || install.isPending || installing}
                >
                  <SelectTrigger aria-label={t('localModels.backend')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {backendItems?.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Button
                  disabled={!canManage || !backend || install.isPending || installing}
                  onClick={() => { if (backend) install.mutate(backend) }}
                >
                  {t(engineReady ? 'localModels.reinstall' : 'localModels.install')}
                </Button>
              </div>
              {data.tarea && (
                <div className="space-y-1">
                  <p>{t(`localModels.phase.${data.tarea.fase}`)}</p>
                  <Progress value={data.tarea.progreso} label={t('localModels.installProgress')} />
                  {data.tarea.error && <p role="alert" className="text-destructive">{data.tarea.error}</p>}
                </div>
              )}
              <div className="space-y-2 border-t pt-4">
                <h3 className="font-medium">{t('localModels.server')}</h3>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{t(`localModels.serverState.${data.servidor.estado}`)}</Badge>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!canManage || setServer.isPending || data.servidor.estado === 'arrancando' || (!serverOn && !engineReady)}
                    onClick={() => setServer.mutate(serverOn ? 'apagar' : 'encender')}
                  >
                    {t(serverOn ? 'localModels.stop' : 'localModels.start')}
                  </Button>
                </div>
                {data.servidor.error && <p role="alert" className="text-destructive">{data.servidor.error}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t pt-4">
                <label className="flex items-center gap-3">
                  <Switch
                    checked={data.ajustes.autoArranque}
                    disabled={!canManage || setSettings.isPending}
                    onCheckedChange={autoArranque => setSettings.mutate({ autoArranque })}
                    aria-label={t('localModels.autoStart')}
                  />
                  {t('localModels.autoStart')}
                </label>
                <div className="flex items-center gap-2">
                  <span id="local-model-context-label">{t('localModels.context')}</span>
                  <Select
                    items={contextSizes.map(value => ({ value, label: integer.format(value) }))}
                    value={data.ajustes.contexto}
                    disabled={!canManage || setSettings.isPending}
                    onValueChange={contexto => { if (contexto !== null) setSettings.mutate({ contexto }) }}
                  >
                    <SelectTrigger aria-labelledby="local-model-context-label"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {contextSizes.map(size => <SelectItem key={size} value={size}>{integer.format(size)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <p className="text-muted-foreground">{t('localModels.routerHint')}</p>
            </CardContent>
          </Card>

          <Card id="recomendados">
            <CardHeader><CardTitle role="heading" aria-level={2}>{t('localModels.recommended')}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">{t('localModels.recommendedSource')}</p>
              <CarpetaLlamaCpp puedeGestionar={canManage} />
              {!engineReady && <p id="local-model-engine-required" className="text-muted-foreground">{t('localModels.installFirst')}</p>}
              {catalog.isLoading && <p className="text-muted-foreground">{t('localModels.loading')}</p>}
              {catalog.error && <p role="alert" className="text-destructive">{catalog.error.message}</p>}
              <ul className="divide-y">
                {recommended.map(catalogRow)}
              </ul>
            </CardContent>
          </Card>

          <Card id="unsloth">
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>{t('localModels.recommendedUnsloth')}</CardTitle>
              <p className="text-sm text-muted-foreground">
                {vram > 0
                  ? t('localModels.recommendedUnslothHardware', { vram: gb(vram), ram: gb(data.hardware.ramTotalMb) })
                  : t('localModels.recommendedUnslothHardwareNoGpu', { ram: gb(data.hardware.ramTotalMb) })}
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">
                {t('localModels.recommendedUnslothSource')}{' '}
                <a className="underline" href="https://unsloth.ai/docs/models/qwen4" target="_blank" rel="noreferrer">Unsloth</a>
              </p>
              {!engineReady && <p className="text-muted-foreground">{t('localModels.installFirst')}</p>}
              {catalog.isLoading && <p className="text-muted-foreground">{t('localModels.loading')}</p>}
              {catalog.error && <p role="alert" className="text-destructive">{catalog.error.message}</p>}
              <ul className="divide-y">
                {unslothModels.map(catalogRow)}
              </ul>
              <p className="text-xs text-muted-foreground">{t('localModels.recommendedUnslothLegend')}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>{t('localModels.recommendedAgents')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">{t('localModels.recommendedAgentsSource')}</p>
              {!engineReady && <p className="text-muted-foreground">{t('localModels.installFirst')}</p>}
              {recomendados.isLoading && <p className="text-muted-foreground">{t('localModels.loading')}</p>}
              {recomendados.error && <p role="alert" className="text-destructive">{recomendados.error.message}</p>}
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="text-muted-foreground">
                  {recomendados.data?.fecha
                    ? t('localModels.updateHint', { date: new Date(recomendados.data.fecha).toLocaleString() })
                    : t('localModels.noData')}
                </span>
                <Button
                  size="sm"
                  disabled={!canManage || refreshRecomendados.isPending}
                  onClick={() => refreshRecomendados.mutate()}
                >
                  {t('localModels.updateNow')}
                </Button>
              </div>
              {modelosRecomendados.length === 0 && (
                <p className="text-muted-foreground">{t('localModels.noRecommendations')}</p>
              )}
              {modelosRecomendados.length > 0 && (
                <ul className="divide-y">
                  {modelosRecomendados.map(model => (
                    <li key={model.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="w-full min-w-0 space-y-1 sm:flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-medium">{model.nombre}</h3>
                          {model.nuevo && <Badge variant="outline">{t('localModels.newBadge')}</Badge>}
                          <Badge variant="outline" className={fitColors[model.encaja]}>{t(`localModels.fit.${model.encaja}`)}</Badge>
                          <Badge variant="outline">{t('localModels.downloadCount', { count: integer.format(model.descargas) })}</Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                          <span>{gb(model.tamanoMb)}</span>
                          {model.vision && <Badge variant="outline">{t('localModels.vision')}</Badge>}
                          {model.herramientas && <Badge variant="outline">{t('localModels.tools')}</Badge>}
                        </div>
                        {model.estado === 'error' && <p role="alert" className="text-destructive wrap-anywhere">{model.error}</p>}
                      </div>
                      {downloadButton(model)}
                      {model.estado === 'descargando' && (
                        <Progress value={model.progreso} label={t('localModels.downloadProgress', { name: model.nombre })} />
                      )}
                      {(model.estado === 'descargado' || model.estado === 'cargado') && (
                        <div className="flex items-center gap-2">
                          <Badge variant="secondary">{t('localModels.installed')}</Badge>
                          {deleteButton(model.id, model.nombre)}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle role="heading" aria-level={2}>{t('localModels.searchTitle')}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <form onSubmit={submitSearch} className="flex flex-wrap gap-2">
                <Input
                  type="search"
                  aria-label={t('localModels.searchLabel')}
                  placeholder={t('localModels.searchLabel')}
                  value={searchText}
                  onChange={event => setSearchText(event.target.value)}
                  disabled={!canManage}
                  className="max-w-sm"
                />
                <Button type="submit" disabled={!canManage || searchText.trim().length < 2 || search.isFetching}>
                  {t('localModels.search')}
                </Button>
              </form>
              {(search.isLoading || files.isLoading) && <p className="text-muted-foreground">{t('localModels.loading')}</p>}
              {search.error && <p role="alert" className="text-destructive">{search.error.message}</p>}
              {search.data?.resultados.length === 0 && <p className="text-muted-foreground">{t('localModels.noResults')}</p>}
              <ul className="divide-y">
                {search.data?.resultados.map(result => (
                  <li key={result.repo} className="space-y-2 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-auto max-w-full whitespace-normal wrap-anywhere"
                        disabled={!canManage}
                        aria-expanded={repo === result.repo}
                        onClick={() => setRepo(repo === result.repo ? '' : result.repo)}
                      >
                        {result.repo}
                      </Button>
                      <span className="text-muted-foreground">{t('localModels.downloadCount', { count: integer.format(result.descargas) })}</span>
                    </div>
                    {repo === result.repo && (
                      <>
                        {files.error && <p role="alert" className="text-destructive">{files.error.message}</p>}
                        {files.data?.opciones.length === 0 && <p className="text-muted-foreground">{t('localModels.noFiles')}</p>}
                        <ul className="space-y-2 ps-3">
                          {files.data?.opciones.map(option => {
                            const active = localModels?.find(model => model.id === option.id && model.estado === 'descargando')
                            return (
                              <li key={option.id} className="flex flex-wrap items-center gap-2">
                                <span>{option.quant} · {gb(option.tamanoMb)}</span>
                                <Button
                                  size="sm"
                                  disabled={downloadDisabled || Boolean(active)}
                                  aria-describedby={engineReady ? undefined : 'local-model-engine-required'}
                                  onClick={() => download.mutate(option.id)}
                                >
                                  {t('localModels.download')}
                                </Button>
                                {active && <Progress value={active.progreso} label={t('localModels.downloadProgress', { name: option.quant })} />}
                              </li>
                            )
                          })}
                        </ul>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle role="heading" aria-level={2}>{t('localModels.installedTitle')}</CardTitle></CardHeader>
            <CardContent>
              {models.isLoading && <p className="text-muted-foreground">{t('localModels.loading')}</p>}
              {models.error && <p role="alert" className="text-destructive">{models.error.message}</p>}
              {localModels?.length === 0 && <p className="text-muted-foreground">{t('localModels.noModels')}</p>}
              <ul className="divide-y">
                {localModels?.map(model => (
                  <li key={model.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="min-w-0 wrap-anywhere font-medium">{model.id}</span>
                    <Badge variant="outline">{t(model.estado === 'descargado' ? 'localModels.installed' : `localModels.modelState.${model.estado}`)}</Badge>
                    {model.estado === 'descargando' && <Progress value={model.progreso} label={t('localModels.downloadProgress', { name: model.id })} />}
                    {model.estado === 'error' && (
                      <>
                        <p role="alert" className="text-destructive wrap-anywhere">{model.error}</p>
                        <Button
                          size="sm"
                          disabled={downloadDisabled}
                          aria-describedby={engineReady ? undefined : 'local-model-engine-required'}
                          onClick={() => download.mutate(model.id)}
                        >
                          {t('localModels.retry')}
                        </Button>
                      </>
                    )}
                    {deleteButton(model.id, model.id)}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
