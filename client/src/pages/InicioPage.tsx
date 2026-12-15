// Labcron: lanzador que abre el ícono "Labcron" del instalador de Windows. Abre Claude o Codex en una terminal
// (POST /api/labcron/iniciar-orquestador, el mismo de /orquestador) y muestra lo que falta instalar o configurar.
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Check, Copy, Loader2, RefreshCw, Settings, X } from 'lucide-react'
import { API_BASE, apiFetch, getToken } from '@/lib/api'
import { useI18n } from '@/i18n'
import { copyText } from '@/lib/clipboard'
import { toast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/page-header'
import { InicioActualizaciones } from '@/components/inicio-actualizaciones'
import { ListaConversaciones } from '@/components/orquestador/lista-conversaciones'
import { setupCompleted } from '@/components/labcron-setup-wizard'
import ModeloLocalCard from '@/components/local/modelo-local-card'
import MonitorPc from '@/components/local/monitor-pc'
import { RobotAnimado } from '@/components/agente/robot-animado'
import { TokenUsageBar } from '@/components/token-usage-bar'
import type { TokenUsageData } from '@/lib/routing'

type Item = { id: string; ok: boolean; detalle?: string }
type Instalacion = { items: Item[]; instalador: boolean }
type Proyectos = { carpetas: string[]; puedeAbrir: boolean; codexApi: boolean }
type Modo = 'claude' | 'labcron' | 'codex' | 'codex-api'

export const COMANDO_INSTALAR = 'irm https://raw.githubusercontent.com/Labcron-x/orquestador-labcron/main/instalar.ps1 | iex'

// Los id del servidor llevan guion (git-bash); las claves de i18n van en camelCase (gitBash).
const clave = (id: string) => id.replace(/-(\w)/g, (_, letra: string) => letra.toUpperCase())

function useInstalacion() {
  return useQuery({
    queryKey: ['labcron', 'instalacion'],
    queryFn: () => apiFetch<Instalacion>('/api/labcron/instalacion'),
    refetchOnMount: 'always',
  })
}

// Modelo local: enciende un modelo ya listo de Strata o de llama.cpp (uno a la vez). Se gestiona solo desde la PC
// donde corre Labcron (lo dice /api/local/estado).
function TarjetaStrata() {
  const estado = useQuery({
    queryKey: ['local-models', 'estado'],
    queryFn: () => apiFetch<{ puedeGestionar?: boolean }>('/api/local/estado'),
  })
  return <ModeloLocalCard puedeGestionar={estado.data?.puedeGestionar === true} />
}

function TarjetaRouter({ instalacion }: { instalacion?: Instalacion }) {
  const { t } = useI18n()
  const keys = instalacion?.items.find(item => item.id === 'keys-proveedores')
  const faltaClave = instalacion?.items.some(item => item.id === 'clave-labcron' && !item.ok)
  const navigate = useNavigate()
  // El asistente paso a paso (en Modelos) se ofrece mientras no se haya terminado o no haya ninguna key de proveedor.
  const ofrecerAsistente = !setupCompleted() || keys?.ok === false
  // Con el paso a paso terminado, en su lugar va el presupuesto mensual de tokens (el mismo de Modelos).
  const presupuesto = useQuery({
    queryKey: ['fallback', 'token-usage'],
    queryFn: () => apiFetch<TokenUsageData>('/api/fallback/token-usage'),
    enabled: !ofrecerAsistente,
  })
  return (
    <section aria-labelledby="inicio-router" className="space-y-2 rounded-3xl border bg-card p-6">
      <h2 id="inicio-router" className="text-lg font-semibold">{t('inicio.router.title')}</h2>
      <p className="flex items-center gap-2 text-sm">
        <Check className="size-4 text-emerald-600" aria-hidden />
        {t('inicio.router.running', { origin: window.location.origin })}
      </p>
      {ofrecerAsistente && (
        <Button size="sm" className="border-transparent bg-[#d90bfe] text-white hover:bg-[#b809d8]" onClick={() => navigate('/models?asistente=1')}>
          <Settings className="size-4" />{t('inicio.router.setup')}
        </Button>
      )}
      {keys && (
        <p className="text-sm text-muted-foreground">
          {t('inicio.router.keys', { count: keys.detalle ?? '0' })}{' '}
          <Link to="/keys" className="underline underline-offset-2 hover:text-foreground">{t('inicio.router.manageKeys')}</Link>
        </p>
      )}
      {faltaClave && <p className="text-sm text-muted-foreground">{t('inicio.items.claveLabcron.fix')}</p>}
      {!ofrecerAsistente && presupuesto.data && presupuesto.data.totalBudget > 0 && (
        <div className="pt-2"><TokenUsageBar data={presupuesto.data} compacto /></div>
      )}
    </section>
  )
}

// El agente web (pestaña Agente): chat con tus reglas, skills y agentes, sin abrir una terminal.
function TarjetaAgenteWeb() {
  const { t } = useI18n()
  const navigate = useNavigate()
  return (
    <section aria-labelledby="inicio-agente-web" className="flex flex-col items-center justify-center gap-3 rounded-3xl border bg-card p-6 text-center">
      <RobotAnimado className="size-24 text-primary" />
      <div className="space-y-1">
        <h2 id="inicio-agente-web" className="text-lg font-semibold">{t('inicio.agentWeb.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('inicio.agentWeb.subtitle')}</p>
      </div>
      <Button size="lg" className="min-w-40" onClick={() => navigate('/playground')}>{t('inicio.agentWeb.start')}</Button>
    </section>
  )
}

function TarjetaAgentes() {
  const { t } = useI18n()
  const [seleccion, setSeleccion] = useState('')
  const [continuar, setContinuar] = useState(false)
  const [donde, setDonde] = useState<'proyecto' | 'consulta'>()
  const proyectos = useQuery({
    queryKey: ['labcron', 'proyectos'],
    queryFn: async (): Promise<Proyectos> => {
      const token = getToken()
      const res = await fetch(`${API_BASE}/api/labcron/proyectos`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json() as Omit<Proyectos, 'codexApi'>
      return { ...data, codexApi: res.headers.get('X-Orquestador-Codex-Api') === 'true' }
    },
  })
  const carpetas = proyectos.data?.carpetas
  const cwd = carpetas?.includes(seleccion) ? seleccion : (carpetas?.length === 1 ? carpetas[0] : '')
  // Sin carpetas de proyecto, la opción por defecto es la consulta nueva.
  const consulta = donde ? donde === 'consulta' : carpetas?.length === 0
  const abrir = useMutation({
    mutationFn: (modo: Modo) => apiFetch<{ ok: true }>('/api/labcron/iniciar-orquestador', {
      method: 'POST', body: JSON.stringify(consulta ? { modo, consulta: true } : { modo, cwd, continuar }),
    }),
    onSuccess: () => toast.success(t('orquestador.opened')),
    onError: () => {
      toast.error(t('orquestador.openError'))
      void proyectos.refetch()
    },
  })
  const modos: [Modo, string][] = [
    ['claude', 'Claude'],
    ['labcron', t('orquestador.labcron')],
    ['codex', t('inicio.agents.codex')],
  ]
  if (proyectos.data?.codexApi) modos.push(['codex-api', t('inicio.agents.codexApi')])

  return (
    <section aria-labelledby="inicio-agentes" className="space-y-4 rounded-3xl border bg-card p-6">
      <h2 id="inicio-agentes" className="text-lg font-semibold">{t('inicio.agents.title')}</h2>
      <fieldset className="flex flex-wrap gap-x-6 gap-y-2 text-sm" disabled={abrir.isPending}>
        <legend className="sr-only">{t('inicio.agents.where')}</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="inicio-donde" checked={!consulta} onChange={() => setDonde('proyecto')} />
          {t('inicio.agents.inProject')}
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="inicio-donde" checked={consulta} onChange={() => setDonde('consulta')} />
          {t('inicio.agents.newChat')}
        </label>
      </fieldset>
      {!consulta && <div className="flex flex-wrap items-end gap-4">
        <label className="grid w-full gap-1 text-sm sm:max-w-xl">
          {t('orquestador.projectFolder')}
          <select value={cwd} title={cwd || undefined} onChange={e => setSeleccion(e.target.value)}
            disabled={!carpetas?.length || abrir.isPending}
            className="w-full rounded-lg border bg-background px-3 py-2 text-sm">
            <option value="" disabled>{t('orquestador.chooseFolder')}</option>
            {carpetas?.map(carpeta => {
              const nombre = carpeta.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1)
              return <option key={carpeta} value={carpeta}>{nombre ? `${nombre} — ${carpeta}` : carpeta}</option>
            })}
          </select>
        </label>
        <label className="flex items-center gap-2 py-2 text-sm">
          <input type="checkbox" checked={continuar} onChange={e => setContinuar(e.target.checked)} disabled={abrir.isPending} />
          {t('orquestador.resumeLast')}
        </label>
      </div>}
      <div className="flex flex-wrap gap-3">
        {modos.map(([modo, etiqueta]) => (
          <Button key={modo} size="lg" variant={modo === 'claude' ? 'default' : 'outline'}
            disabled={(!consulta && !cwd) || !proyectos.data?.puedeAbrir || abrir.isPending}
            onClick={() => abrir.mutate(modo)}>
            {abrir.isPending && abrir.variables === modo && <Loader2 className="size-4 animate-spin" />}
            {etiqueta}
          </Button>
        ))}
      </div>
      {proyectos.isPending && <p role="status" className="text-sm text-muted-foreground">{t('common.loading')}</p>}
      {proyectos.isError && <p role="status" className="text-sm text-muted-foreground">{t('orquestador.projectsError')}</p>}
      {proyectos.data?.puedeAbrir === false && <p className="text-sm text-muted-foreground">{t('orquestador.localOnly')}</p>}
      {!consulta && carpetas?.length === 0 && <p className="text-sm text-muted-foreground">{t('inicio.agents.noProjects')}</p>}
    </section>
  )
}

function TarjetaFalta({ consulta }: { consulta: ReturnType<typeof useInstalacion> }) {
  const { t } = useI18n()
  const revisadaClaveInicial = useRef(false)
  const { mutate: guardarClave, isPending: guardandoClave } = useMutation({
    meta: { silenceToast: true },
    mutationFn: () => apiFetch<{ ok: true; archivos: number }>('/api/labcron/instalacion/clave', { method: 'POST' }),
    onSuccess: async () => {
      toast.success(t('inicio.missing.keySaved'))
      await consulta.refetch()
    },
    onError: () => toast.error(t('inicio.missing.keyError')),
  })
  const crearIcono = useMutation({
    meta: { silenceToast: true },
    mutationFn: () => apiFetch<{ ok: true }>('/api/labcron/instalacion/acceso-directo', { method: 'POST' }),
    onSuccess: async () => { await consulta.refetch() },
    onError: error => toast.error(error.message || t('inicio.missing.shortcutError')),
  })
  const iniciarSesion = useMutation({
    meta: { silenceToast: true },
    mutationFn: (agente: 'claude' | 'codex') => apiFetch<{ ok: true }>('/api/labcron/instalacion/login', {
      method: 'POST', body: JSON.stringify({ agente }),
    }),
    onSuccess: () => toast.success(t('inicio.missing.loginOpened')),
    onError: () => toast.error(t('inicio.missing.loginError')),
  })
  const completar = useMutation({
    mutationFn: () => apiFetch<{ ok: true }>('/api/labcron/instalacion/completar', { method: 'POST' }),
    onSuccess: () => toast.success(t('inicio.missing.opened')),
    onError: () => toast.error(t('inicio.missing.openError')),
  })
  const data = consulta.data
  const faltan = data?.items.filter(item => !item.ok) ?? []

  useEffect(() => {
    if (revisadaClaveInicial.current || !consulta.isFetchedAfterMount || consulta.isFetching || !consulta.isSuccess) return
    revisadaClaveInicial.current = true
    if (data?.items.some(item => item.id === 'clave-labcron' && !item.ok)) guardarClave()
  }, [consulta.isFetchedAfterMount, consulta.isFetching, consulta.isSuccess, data, guardarClave])

  return (
    <section aria-labelledby="inicio-falta" className="space-y-4 rounded-3xl border bg-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="inicio-falta" className="text-lg font-semibold">{t('inicio.missing.title')}</h2>
        <Button size="sm" variant="ghost" onClick={() => void consulta.refetch()} disabled={consulta.isFetching}>
          <RefreshCw className={consulta.isFetching ? 'size-3.5 animate-spin' : 'size-3.5'} />
          {t('inicio.missing.recheck')}
        </Button>
      </div>
      {consulta.isPending && <p role="status" className="text-sm text-muted-foreground">{t('common.loading')}</p>}
      {consulta.isError && <p role="status" className="text-sm text-muted-foreground">{t('inicio.missing.error')}</p>}
      {data && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {data.items.map(item => (
            <li key={item.id} className="flex items-start gap-2 text-sm">
              {item.ok
                ? <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label={t('inicio.missing.ok')} />
                : <X className="mt-0.5 size-4 shrink-0 text-destructive" aria-label={t('inicio.missing.notOk')} />}
              <div>
                <span id={`inicio-item-${item.id}`} className={item.ok ? undefined : 'font-medium'}>
                  {t(`inicio.items.${clave(item.id)}.name`)}
                </span>
                {!item.ok && <span className="block text-muted-foreground">{t(`inicio.items.${clave(item.id)}.fix`)}</span>}
                {!item.ok && (item.id === 'login-claude' || item.id === 'login-codex') && (
                  <Button size="sm" variant="outline" className="mt-1" disabled={iniciarSesion.isPending}
                    aria-describedby={`inicio-item-${item.id}`}
                    onClick={() => iniciarSesion.mutate(item.id === 'login-claude' ? 'claude' : 'codex')}>
                    {t('inicio.missing.login')}
                  </Button>
                )}
                {!item.ok && item.id === 'keys-proveedores' && (
                  <Link to="/keys" className="mt-1 inline-flex h-7 items-center rounded-lg border bg-background px-2.5 text-[0.8rem] font-medium hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
                    {t('inicio.missing.addKeys')}
                  </Link>
                )}
                {!item.ok && item.id === 'acceso-directo' && (
                  <Button size="sm" variant="outline" className="mt-1" disabled={crearIcono.isPending}
                    onClick={() => crearIcono.mutate()}>
                    {t('inicio.missing.createShortcut')}
                  </Button>
                )}
                {!item.ok && item.id === 'clave-labcron' && (
                  <Button size="sm" variant="outline" className="mt-1" disabled={guardandoClave} onClick={() => {
                    revisadaClaveInicial.current = true
                    guardarClave()
                  }}>
                    {guardandoClave && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                    {t('inicio.missing.saveKey')}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {data && faltan.length === 0 && <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{t('inicio.missing.allSet')}</p>}
      {data?.instalador && faltan.length > 0 && (
        <Button onClick={() => completar.mutate()} disabled={completar.isPending}>
          {completar.isPending && <Loader2 className="size-4 animate-spin" />}
          {t('inicio.missing.complete')}
        </Button>
      )}
      {data && !data.instalador && faltan.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">{t('inicio.missing.install')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded-lg bg-muted px-3 py-2 font-mono text-xs break-all">{COMANDO_INSTALAR}</code>
            <Button size="sm" variant="outline" onClick={async () => {
              if (await copyText(COMANDO_INSTALAR)) toast.success(t('inicio.missing.copied'))
            }}>
              <Copy className="size-3.5" />
              {t('inicio.missing.copy')}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}

export default function InicioPage() {
  const { t } = useI18n()
  const instalacion = useInstalacion()
  return (
    <div className="space-y-6">
      <PageHeader title={t('inicio.title')} description={t('inicio.description')} divider={false} actions={<InicioActualizaciones />} />
      <div className="grid gap-6 lg:grid-cols-3">
        <TarjetaRouter instalacion={instalacion.data} />
        <TarjetaStrata />
        <MonitorPc />
      </div>
      <div className="grid gap-6 lg:grid-cols-4">
        <TarjetaAgenteWeb />
        <TarjetaAgentes />
        <ListaConversaciones />
      </div>
      <TarjetaFalta consulta={instalacion} />
    </div>
  )
}
